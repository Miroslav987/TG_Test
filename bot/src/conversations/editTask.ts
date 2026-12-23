import { InlineKeyboard } from "grammy";
import {
  canManageTask, deadlineFromStr, formatDeadline, notifyBlockerOpened, notifyDeadlineChanged, notifyTaskComment,
  notifyTasksCompleted, openBlocker, prisma, STATUS_LABELS, toDateStr, updateTask, type FreeStatus, type TaskChanges,
} from "@standup/shared";
import type { BotUser, DialogContext, MyConversation } from "../context";
import { listColleagues } from "../services/colleagues";
import { askButtons, askDeadline, pickColleague, pickProject, waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";

const GONE = "Задача не найдена или уже удалена.";

export interface EditTaskArgs {
  taskId: string;
  /** Сразу перейти к этому полю, не показывая меню. */
  step?: "deadline" | "project";
}

/** Спрашивает, что мешает и кто поможет. Возвращает false, если человек передумал. */
export async function askBlocker(
  conversation: MyConversation,
  ctx: DialogContext,
  user: BotUser,
  taskId: string,
  title: string,
  knownReason?: string,
): Promise<boolean> {
  let reason = knownReason;
  if (!reason) {
    await ctx.reply("Что мешает? Напиши или надиктуй коротко:\n(или напиши /menu, чтобы отменить)");
    reason = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
  }

  const people = await conversation.external(() => listColleagues({ id: { not: user.id } }));
  const helper = people.length === 0 ? { id: "none", label: "" } : await pickColleague(conversation, ctx, {
    prompt: `Кто может помочь с задачей «${truncate(title, MAX_TITLE_LENGTH)}»?`,
    people,
    extra: [{ id: "none", label: "🤷 Никто или не знаю" }],
  });
  if (!helper) return false;
  const helperId = helper.id === "none" ? null : helper.id;

  const result = await conversation.external(async () => {
    const blocker = await openBlocker(taskId, { reason, helperId, actorId: user.id });
    return blocker && { delivered: helperId !== null && await notifyBlockerOpened(blocker.id) };
  });
  if (!result) await ctx.reply(GONE);
  else if (!helperId) await ctx.reply("⛔ Отметил. Это увидит руководитель в сводке дня, а я буду уточнять, не решилось ли.");
  else if (result.delivered) await ctx.reply(`⛔ Отметил и написал: ${helper.label}. Буду напоминать, пока не решится.`);
  else await ctx.reply(`⛔ Отметил, но не смог написать: ${helper.label} сейчас без связи с ботом. Лучше сообщи лично.`);
  return true;
}

export async function editTaskConversation(conversation: MyConversation, ctx: DialogContext, { taskId, step }: EditTaskArgs) {
  const user = await conversation.external((outer) => outer.user);
  const task = await conversation.external(() =>
    prisma.task.findUnique({
      where: { id: taskId },
      include: { project: true, comments: { orderBy: { createdAt: "desc" }, take: 3, include: { author: true } } },
    }));
  if (!task) {
    await ctx.reply(GONE);
    return;
  }
  if (!canManageTask(user, task)) {
    await ctx.reply("Нет доступа к этой задаче.");
    return;
  }

  const update = async (changes: TaskChanges, done = "✅ Задача обновлена") => {
    const updated = await conversation.external(async () => {
      const result = await updateTask(taskId, changes, user.id);
      if (!result) return false;
      if (changes.status === "DONE" && result.before.status !== "DONE") await notifyTasksCompleted([taskId], user);
      if (changes.deadline !== undefined && result.before.deadline?.getTime() !== result.after.deadline?.getTime()) {
        await notifyDeadlineChanged(taskId, user);
      }
      return true;
    });
    await ctx.reply(updated ? done : GONE);
  };

  let action: string | undefined = step;
  if (!action) {
    const comments = task.comments.toReversed()
      .map(({ author, text }) => `💬 ${author?.name ?? "Коллега"}: ${truncate(text, 200)}`);
    const details = [
      `Что изменить в задаче «${truncate(task.title, MAX_TITLE_LENGTH)}» (${task.project?.name ?? "личная"})?`,
      `Статус: ${STATUS_LABELS[task.status]}${task.deadline ? `, срок: ${formatDeadline(task.deadline)}` : ""}`,
      ...comments,
    ];
    action = await askButtons(conversation, ctx, details.join("\n"), new InlineKeyboard()
      .text("📝 Изменить текст", "text").text("🔄 Изменить статус", "status").row()
      .text("📅 Изменить срок", "deadline").text("📂 Изменить проект", "project").row()
      .text("💬 Комментарий", "comment").text("❌ Отмена", "cancel"));
  }

  if (action === "text") {
    await ctx.reply("Введи новый текст задачи:\n(или напиши /menu, чтобы отменить)");
    await update({ title: await waitForText(conversation, ctx, MAX_TITLE_LENGTH) });
    return;
  }

  if (action === "deadline") {
    const today = toDateStr(new Date(await conversation.now()), user.timezone);
    const deadline = await askDeadline(conversation, ctx, `Срок задачи «${truncate(task.title, MAX_TITLE_LENGTH)}»?`, today);
    if (deadline === undefined) return;
    await update(
      { deadline: deadline ? deadlineFromStr(deadline) : null },
      deadline ? `✅ Срок: ${formatDeadline(deadlineFromStr(deadline))}` : "✅ Задача без срока",
    );
    return;
  }

  if (action === "project") {
    // Чужую задачу руководитель может перенести только в проекты, где он руководит или участвует сам
    const projects = await conversation.external(() =>
      prisma.project.findMany({
        where: {
          isActive: true,
          ...(user.isAdmin ? {} : { OR: [{ users: { some: { id: user.id } } }, { managers: { some: { id: user.id } } }] }),
        },
        orderBy: { name: "asc" },
      }));
    const project = await pickProject(conversation, ctx, "К какому проекту отнести задачу?", projects);
    if (project) await update({ projectId: project.id }, `✅ Проект задачи: ${project.id ? `«${project.name}»` : "без проекта"}`);
    return;
  }

  if (action === "comment") {
    await ctx.reply("Напиши или надиктуй комментарий:\n(или напиши /menu, чтобы отменить)");
    const text = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
    const saved = await conversation.external(async () => {
      if ((await prisma.task.count({ where: { id: taskId } })) === 0) return false;
      const { id } = await prisma.taskComment.create({ data: { taskId, authorId: user.id, text } });
      await notifyTaskComment(id);
      return true;
    });
    await ctx.reply(saved ? "✅ Комментарий добавлен" : GONE);
    return;
  }

  if (action === "status") {
    const statusKeyboard = new InlineKeyboard()
      .text(`⚪ ${STATUS_LABELS.TODO}`, "TODO").row()
      .text(`🔵 ${STATUS_LABELS.IN_PROGRESS}`, "IN_PROGRESS").row()
      .text(`⛔ ${STATUS_LABELS.BLOCKED}`, "BLOCKED").row()
      .text(`✅ ${STATUS_LABELS.DONE}`, "DONE").row()
      .text("❌ Отмена", "cancel");
    const status = await askButtons(conversation, ctx, "Выбери новый статус:", statusKeyboard);
    if (status === "BLOCKED") {
      await askBlocker(conversation, ctx, user, taskId, task.title);
      return;
    }
    if (status !== "cancel") {
      await update({ status: status as FreeStatus });
      return;
    }
  }

  await ctx.reply("❌ Отменено.");
}
