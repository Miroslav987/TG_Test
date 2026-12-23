import { Composer, InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import {
  canDeleteTask, canManageTask, isOverdue, notifyBlockerResolved, notifyTasksCompleted, ownTasksWhere, prisma, resolveBlocker, toDateStr,
  updateTask, type Actor, type Project, type Task, type TaskStatus,
} from "@standup/shared";
import type { MyContext } from "../context";
import { UNDO_WINDOW_MS } from "../services/taskCards";
import { deadlineMark } from "../utils/deadline";
import { MAX_MESSAGE_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";

/** Быстрые кнопки: не открывают диалог и работают, не прерывая уже начатый. */
export const taskActions = new Composer<MyContext>();
export const taskHandlers = new Composer<MyContext>();

const TASKS_PER_MESSAGE = 8;
const MAX_LIST_TITLE_LENGTH = 200;
const MAX_BUTTON_TITLE_LENGTH = 22;
const CONTINUATION = "(продолжение)";
const CANNOT_DELETE = { text: "Эту задачу поставил не ты. Удалить её может руководитель проекта или админ.", show_alert: true };

const STATUS_ICONS: Record<TaskStatus, string> = { TODO: "⚪", IN_PROGRESS: "🔵", BLOCKED: "⛔", DONE: "✅" };

type ListedTask = Task & { project: Project | null };

function renderTaskList(actor: Actor, tasks: ListedTask[], openCount: number, isContinuation: boolean, today: string) {
  const projectName = truncate(tasks[0].project?.name ?? "Без проекта", 100);
  const lines = [`📂 ${projectName} — открыто: ${openCount}${isContinuation ? ` ${CONTINUATION}` : ""}`];
  const keyboard = new InlineKeyboard();

  tasks.forEach((task, index) => {
    const number = index + 1;
    lines.push(`${number}. ${STATUS_ICONS[task.status]} ${truncate(task.title, MAX_LIST_TITLE_LENGTH)}${deadlineMark(task, today)}`);
    keyboard
      .text(`${task.status === "DONE" ? "↩️" : "✅"} ${number}. ${truncate(task.title, MAX_BUTTON_TITLE_LENGTH)}`, `tt_${task.id}`)
      .text("✏️", `edit_task_${task.id}`);
    if (canDeleteTask(actor, task)) keyboard.text("🗑", `delete_task_${task.id}`);
    keyboard.row();
  });
  if (tasks.every((task) => task.status === "DONE")) lines.push("\n🎉 Всё из этого списка сделано");
  return { text: lines.join("\n"), keyboard };
}

export async function showMyTasks(ctx: MyContext) {
  const today = toDateStr(new Date(), ctx.user.timezone);
  const tasks = await prisma.task.findMany({
    where: { status: { not: "DONE" }, ...ownTasksWhere(ctx.user.id) },
    include: { project: true },
    // Ближайшие сроки первыми, поэтому просроченные всегда вверху списка
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
  });
  if (tasks.length === 0) {
    await ctx.reply("У тебя сейчас нет открытых задач 🎉");
    return;
  }

  const groups = new Map<string | null, ListedTask[]>();
  for (const task of tasks) groups.set(task.projectId, [...(groups.get(task.projectId) ?? []), task]);
  // Сначала проекты с просроченными задачами, потом по алфавиту, личные задачи в конце
  const sorted = [...groups.values()].sort(([a], [b]) => {
    const urgency = Number(isOverdue(b, today)) - Number(isOverdue(a, today));
    if (urgency !== 0) return urgency;
    if (!a.project || !b.project) return a.project ? -1 : 1;
    return a.project.name.localeCompare(b.project.name);
  });

  for (const group of sorted) {
    for (let start = 0; start < group.length; start += TASKS_PER_MESSAGE) {
      const { text, keyboard } = renderTaskList(ctx.user, group.slice(start, start + TASKS_PER_MESSAGE), group.length, start > 0, today);
      await ctx.reply(text, { reply_markup: keyboard });
    }
  }
}

/** Перерисовывает список, из которого нажали кнопку: состав задач берётся из его клавиатуры. */
async function refreshTaskList(ctx: MyContext) {
  const message = ctx.callbackQuery?.message;
  const ids = (message?.reply_markup?.inline_keyboard ?? []).flatMap(([button]) =>
    button && "callback_data" in button && button.callback_data.startsWith("tt_") ? [button.callback_data.slice(3)] : []);
  if (ids.length === 0) return;

  const found = await prisma.task.findMany({ where: { id: { in: ids } }, include: { project: true } });
  const tasks = ids.flatMap((id) => found.find((task) => task.id === id) ?? []);
  if (tasks.length === 0) {
    await ctx.editMessageText("Список пуст").catch(() => {});
    return;
  }

  const openCount = await prisma.task.count({
    where: { projectId: tasks[0].projectId, status: { not: "DONE" }, ...ownTasksWhere(ctx.user.id) },
  });
  const isContinuation = (message?.text ?? "").split("\n")[0].includes(CONTINUATION);
  const { text, keyboard } = renderTaskList(
    ctx.user, tasks, openCount, isContinuation, toDateStr(new Date(), ctx.user.timezone));
  await ctx.editMessageText(text, { reply_markup: keyboard }).catch(() => {});
}

taskActions.callbackQuery(/^tt_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (task && !canManageTask(ctx.user, task)) {
    await ctx.answerCallbackQuery("Нет доступа").catch(() => {});
    return;
  }

  let answer = "Задача уже удалена";
  if (task) {
    const status = task.status === "DONE" ? "TODO" : "DONE";
    if (await updateTask(task.id, { status }, ctx.user.id)) answer = status === "DONE" ? "✅ Выполнено" : "↩️ Вернул в работу";
  }
  await ctx.answerCallbackQuery(answer).catch(() => {});
  await refreshTaskList(ctx);
  if (task && task.status !== "DONE") await notifyTasksCompleted([task.id], ctx.user);
});

taskActions.callbackQuery(/^delete_task_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (!task) {
    await ctx.answerCallbackQuery("Задача уже удалена").catch(() => {});
    return;
  }
  if (!canDeleteTask(ctx.user, task)) {
    await ctx.answerCallbackQuery(CANNOT_DELETE).catch(() => {});
    return;
  }
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.reply(`Удалить задачу «${truncate(task.title, MAX_TITLE_LENGTH)}»?`, {
    reply_markup: new InlineKeyboard().text("✅ Да, удалить", `dtc_${task.id}`).text("↩️ Нет", `dtn_${task.id}`),
  });
});

taskActions.callbackQuery(/^dtc_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (task && !canDeleteTask(ctx.user, task)) {
    await ctx.answerCallbackQuery(CANNOT_DELETE).catch(() => {});
    return;
  }
  const { count } = await prisma.task.deleteMany({ where: { id: ctx.match[1] } });
  await ctx.answerCallbackQuery(count > 0 ? "Задача удалена" : "Уже удалена").catch(() => {});
  await ctx.deleteMessage().catch(() => {});
});

taskActions.callbackQuery(/^dtn_/, async (ctx) => {
  await ctx.answerCallbackQuery("Отменено").catch(() => {});
  await ctx.deleteMessage().catch(() => {});
});

taskActions.callbackQuery(/^ack_task_(.+)$/, async (ctx) => {
  const now = new Date();
  const { count } = await prisma.task.updateMany({
    where: { id: ctx.match[1], assigneeId: ctx.user.id }, data: { acknowledgedAt: now },
  });
  if (count === 0) {
    await ctx.answerCallbackQuery({ text: "Задача удалена или назначена другому", show_alert: true }).catch(() => {});
    return;
  }
  await ctx.answerCallbackQuery("Принято!").catch(() => {});
  const text = truncate(ctx.callbackQuery.message?.text ?? "📌 Задача", MAX_MESSAGE_LENGTH);
  const acknowledged = formatInTimeZone(now, ctx.user.timezone, "dd.MM.yyyy, HH:mm");
  await ctx.editMessageText(`${text}\n\n✅ Принято ${acknowledged}`).catch(() => {});
});

taskActions.callbackQuery(/^undo_task_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (task && (task.createdById !== ctx.user.id || Date.now() - task.createdAt.getTime() > UNDO_WINDOW_MS)) {
    await ctx.answerCallbackQuery({ text: "Отменить уже нельзя. Удалить задачу можно в «Моих задачах».", show_alert: true }).catch(() => {});
    await ctx.editMessageReplyMarkup().catch(() => {});
    return;
  }
  if (task) await prisma.task.deleteMany({ where: { id: task.id } });
  await ctx.answerCallbackQuery(task ? "Отменено" : "Задача уже удалена").catch(() => {});
  await ctx.editMessageText(task ? `↩️ Задача «${task.title}» отменена.` : "Задача уже удалена.").catch(() => {});
});

taskActions.callbackQuery(/^blk_done_(.+)$/, async (ctx) => {
  const blocker = await prisma.blocker.findUnique({ where: { id: ctx.match[1] }, include: { task: true } });
  const isInvolved = blocker && (blocker.helperId === ctx.user.id || blocker.reportedById === ctx.user.id ||
    canManageTask(ctx.user, blocker.task));
  if (blocker && !isInvolved) {
    await ctx.answerCallbackQuery("Нет доступа").catch(() => {});
    return;
  }
  const resolved = blocker !== null && await resolveBlocker(blocker.id, ctx.user.id);
  await ctx.answerCallbackQuery(resolved ? "✅ Решено" : "Уже неактуально").catch(() => {});
  const text = truncate(ctx.callbackQuery.message?.text ?? "⛔ Блокер", MAX_MESSAGE_LENGTH);
  await ctx.editMessageText(`${text}\n\n${resolved ? "✅ Решено, задача снова в работе" : "Уже неактуально"}`).catch(() => {});
  if (resolved) await notifyBlockerResolved(blocker.id, ctx.user);
});

taskHandlers.callbackQuery(/^blk_ans_(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.conversation.enter("answerBlocker", ctx.match[1]);
});

taskHandlers.hears("📋 Мои задачи", showMyTasks);
taskHandlers.command("mytasks", showMyTasks);
taskHandlers.hears("➕ Новая задача", (ctx) => ctx.conversation.enter("newTask"));
taskHandlers.command("newtask", (ctx) => ctx.conversation.enter("newTask"));
taskHandlers.hears("📤 Назначить задачу", (ctx) => ctx.conversation.enter("assignTask"));
taskHandlers.command("assign", (ctx) => ctx.conversation.enter("assignTask"));

const EDIT_STEPS = { edit_task: undefined, task_date: "deadline", task_proj: "project" } as const;

for (const [button, step] of Object.entries(EDIT_STEPS)) {
  taskHandlers.callbackQuery(new RegExp(`^${button}_(.+)$`), async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.conversation.enter("editTask", { taskId: ctx.match[1], step });
  });
}
