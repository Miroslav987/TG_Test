import type { User } from "@prisma/client";
import { prisma } from "./client";
import { formatDeadline } from "./dates";
import { escapeHtml, sendTelegramMessage, type InlineButton } from "./telegram";
import { webAppRow } from "./webApp";

// Личные уведомления о задачах, общие для бота и сайта. Ни одна функция не бросает
// ошибок доставки: возвращают, дошло ли сообщение.

/** Повторное «выполнено» в течение этого времени — это исправление случайного нажатия. */
const COMPLETION_REPEAT_MS = 10 * 60 * 1000;

const MAX_COMPLETED_IN_MESSAGE = 20;

export const isReachable = (user: Pick<User, "telegramId" | "isActive" | "botBlockedAt">) =>
  user.isActive && user.telegramId !== null && user.botBlockedAt === null;

async function send(user: User | null, html: string, keyboard?: InlineButton[][]) {
  return user !== null && isReachable(user) && sendTelegramMessage(user.telegramId!, html, keyboard);
}

/** Новому исполнителю. Себе о собственной задаче не пишем. */
export async function notifyTaskAssigned(taskId: string, actor: { id: string; name: string }): Promise<boolean> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, include: { assignee: true, project: true } });
  if (!task || task.assigneeId === actor.id) return true;
  return send(
    task.assignee,
    `📌 <b>Вам назначена новая задача</b>\n${escapeHtml(task.title)}\n\nОт: ${escapeHtml(actor.name)}\n` +
    `Проект: ${escapeHtml(task.project?.name ?? "Без проекта")}\nСрок: ${task.deadline ? formatDeadline(task.deadline) : "не указан"}`,
    [[{ text: "✅ Принял", callback_data: `ack_task_${task.id}` }], ...webAppRow("📱 Открыть задачу", `/tasks/${task.id}`)],
  );
}

/** Исполнителю, если срок изменил кто-то другой. */
export async function notifyDeadlineChanged(taskId: string, actor: { id: string; name: string }): Promise<void> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, include: { assignee: true } });
  if (!task || task.assigneeId === actor.id) return;
  const deadline = task.deadline ? `новый срок ${formatDeadline(task.deadline)}` : "срок снят";
  await send(task.assignee, `📅 ${escapeHtml(actor.name)} изменил(а) срок задачи «${escapeHtml(task.title)}»: <b>${deadline}</b>`);
}

/** Авторам поручений: одно сообщение каждому, сколько бы задач ни закрыли разом. */
export async function notifyTasksCompleted(taskIds: string[], actor: { id: string; name: string }): Promise<void> {
  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds }, status: "DONE", createdById: { not: null }, NOT: { createdById: actor.id } },
    include: {
      creator: true,
      _count: {
        select: { events: { where: { type: "STATUS", newValue: "DONE", createdAt: { gte: new Date(Date.now() - COMPLETION_REPEAT_MS) } } } },
      },
    },
  });
  const byCreator = new Map<string, typeof tasks>();
  for (const task of tasks) {
    if (task._count.events > 1) continue;
    byCreator.set(task.createdById!, [...(byCreator.get(task.createdById!) ?? []), task]);
  }
  for (const group of byCreator.values()) {
    const lines = group.slice(0, MAX_COMPLETED_IN_MESSAGE).map((task) => `• ${escapeHtml(task.title.slice(0, 150))}`);
    if (group.length > lines.length) lines.push(`…и ещё ${group.length - lines.length}`);
    await send(group[0].creator, `✅ <b>${escapeHtml(actor.name)}</b> — выполнено:\n${lines.join("\n")}`);
  }
}

export const blockerKeyboard = (blockerId: string) => [[
  { text: "✅ Решено", callback_data: `blk_done_${blockerId}` },
  { text: "💬 Ответить", callback_data: `blk_ans_${blockerId}` },
]];

/** Тому, кто может помочь. */
export async function notifyBlockerOpened(blockerId: string): Promise<boolean> {
  const blocker = await prisma.blocker.findUnique({
    where: { id: blockerId }, include: { helper: true, reportedBy: true, task: { include: { project: true } } },
  });
  if (!blocker?.helper) return false;
  return send(
    blocker.helper,
    `⛔ <b>${escapeHtml(blocker.reportedBy?.name ?? "Коллега")}</b> не может продолжить без твоей помощи\n\n` +
    `Задача: ${escapeHtml(blocker.task.title)}\nПроект: ${escapeHtml(blocker.task.project?.name ?? "Без проекта")}\n` +
    `Что мешает: ${escapeHtml(blocker.reason)}`,
    blockerKeyboard(blocker.id),
  );
}

/** Автору блокера и исполнителю, кроме того, кто сам его снял. */
export async function notifyBlockerResolved(blockerId: string, actor: { id: string; name: string }): Promise<void> {
  const blocker = await prisma.blocker.findUnique({
    where: { id: blockerId }, include: { reportedBy: true, task: { include: { assignee: true } } },
  });
  if (!blocker) return;
  const people = new Map([blocker.reportedBy, blocker.task.assignee].flatMap((user) => (user ? [[user.id, user]] : [])));
  people.delete(actor.id);
  for (const user of people.values()) {
    await send(user, `✅ ${escapeHtml(actor.name)}: препятствие снято, можно продолжать\n\nЗадача: ${escapeHtml(blocker.task.title)}`);
  }
}

/** Участникам задачи о новом комментарии. */
export async function notifyTaskComment(commentId: string): Promise<void> {
  const comment = await prisma.taskComment.findUnique({
    where: { id: commentId }, include: { author: true, task: { include: { assignee: true, creator: true } } },
  });
  if (!comment) return;
  const people = new Map([comment.task.assignee, comment.task.creator].flatMap((user) => (user ? [[user.id, user]] : [])));
  if (comment.authorId) people.delete(comment.authorId);
  for (const user of people.values()) {
    await send(
      user,
      `💬 <b>${escapeHtml(comment.author?.name ?? "Коллега")}</b> к задаче «${escapeHtml(comment.task.title)}»:\n${escapeHtml(comment.text)}`,
      webAppRow("📱 Открыть задачу", `/tasks/${comment.taskId}`),
    );
  }
}
