import { Composer, InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import { prisma, type Project, type Task, type TaskStatus, type User } from "@standup/shared";
import type { MyContext } from "../context";
import { MAX_MESSAGE_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";

/** Быстрые кнопки: не открывают диалог и работают, не прерывая уже начатый. */
export const taskActions = new Composer<MyContext>();
export const taskHandlers = new Composer<MyContext>();

const TASKS_PER_MESSAGE = 8;
const MAX_LIST_TITLE_LENGTH = 200;
const MAX_BUTTON_TITLE_LENGTH = 22;
const CONTINUATION = "(продолжение)";

const STATUS_ICONS: Record<TaskStatus, string> = { TODO: "⚪", IN_PROGRESS: "🔵", BLOCKED: "⛔", DONE: "✅" };

type ListedTask = Task & { project: Project | null };

/** Свои задачи и созданные собой личные без исполнителя. */
const ownTasks = (user: User) => ({ OR: [{ assigneeId: user.id }, { assigneeId: null, createdById: user.id }] });

const canManage = (user: User, task: Task) =>
  user.isAdmin || task.assigneeId === user.id || (task.assigneeId === null && task.createdById === user.id);

function renderTaskList(tasks: ListedTask[], openCount: number, isContinuation: boolean) {
  const projectName = truncate(tasks[0].project?.name ?? "Без проекта", 100);
  const lines = [`📂 ${projectName} — открыто: ${openCount}${isContinuation ? ` ${CONTINUATION}` : ""}`];
  const keyboard = new InlineKeyboard();

  tasks.forEach((task, index) => {
    const number = index + 1;
    lines.push(`${number}. ${STATUS_ICONS[task.status]} ${truncate(task.title, MAX_LIST_TITLE_LENGTH)}`);
    keyboard
      .text(`${task.status === "DONE" ? "↩️" : "✅"} ${number}. ${truncate(task.title, MAX_BUTTON_TITLE_LENGTH)}`, `tt_${task.id}`)
      .text("✏️", `edit_task_${task.id}`)
      .text("🗑", `delete_task_${task.id}`).row();
  });
  if (tasks.every((task) => task.status === "DONE")) lines.push("\n🎉 Всё из этого списка сделано");
  return { text: lines.join("\n"), keyboard };
}

export async function showMyTasks(ctx: MyContext) {
  const tasks = await prisma.task.findMany({
    where: { status: { not: "DONE" }, ...ownTasks(ctx.user) },
    include: { project: true },
    orderBy: { createdAt: "asc" },
  });
  if (tasks.length === 0) {
    await ctx.reply("У тебя сейчас нет открытых задач 🎉");
    return;
  }

  const groups = new Map<string | null, ListedTask[]>();
  for (const task of tasks) groups.set(task.projectId, [...(groups.get(task.projectId) ?? []), task]);
  // Проекты по алфавиту, личные задачи в конце
  const sorted = [...groups.values()].sort(([a], [b]) => {
    if (!a.project || !b.project) return a.project ? -1 : 1;
    return a.project.name.localeCompare(b.project.name);
  });

  for (const group of sorted) {
    for (let start = 0; start < group.length; start += TASKS_PER_MESSAGE) {
      const { text, keyboard } = renderTaskList(group.slice(start, start + TASKS_PER_MESSAGE), group.length, start > 0);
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
    where: { projectId: tasks[0].projectId, status: { not: "DONE" }, ...ownTasks(ctx.user) },
  });
  const isContinuation = (message?.text ?? "").split("\n")[0].includes(CONTINUATION);
  const { text, keyboard } = renderTaskList(tasks, openCount, isContinuation);
  await ctx.editMessageText(text, { reply_markup: keyboard }).catch(() => {});
}

taskActions.callbackQuery(/^tt_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (task && !canManage(ctx.user, task)) {
    await ctx.answerCallbackQuery("Нет доступа").catch(() => {});
    return;
  }

  let answer = "Задача уже удалена";
  if (task) {
    const status = task.status === "DONE" ? "TODO" : "DONE";
    const { count } = await prisma.task.updateMany({ where: { id: task.id }, data: { status } });
    if (count > 0) answer = status === "DONE" ? "✅ Выполнено" : "↩️ Вернул в работу";
  }
  await ctx.answerCallbackQuery(answer).catch(() => {});
  await refreshTaskList(ctx);
});

taskActions.callbackQuery(/^delete_task_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (!task) {
    await ctx.answerCallbackQuery("Задача уже удалена").catch(() => {});
    return;
  }
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.reply(`Удалить задачу «${truncate(task.title, MAX_TITLE_LENGTH)}»?`, {
    reply_markup: new InlineKeyboard().text("✅ Да, удалить", `dtc_${task.id}`).text("↩️ Нет", `dtn_${task.id}`),
  });
});

taskActions.callbackQuery(/^dtc_(.+)$/, async (ctx) => {
  const task = await prisma.task.findUnique({ where: { id: ctx.match[1] } });
  if (task && !canManage(ctx.user, task)) {
    await ctx.answerCallbackQuery("Нет доступа").catch(() => {});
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
  const { count } = await prisma.task.updateMany({ where: { id: ctx.match[1] }, data: { acknowledgedAt: now } });
  if (count === 0) {
    await ctx.answerCallbackQuery({ text: "Задача уже удалена", show_alert: true }).catch(() => {});
    return;
  }
  await ctx.answerCallbackQuery("Принято!").catch(() => {});
  const text = truncate(ctx.callbackQuery.message?.text ?? "📌 Задача", MAX_MESSAGE_LENGTH);
  const acknowledged = formatInTimeZone(now, ctx.user.timezone, "dd.MM.yyyy, HH:mm");
  await ctx.editMessageText(`${text}\n\n✅ Принято ${acknowledged}`).catch(() => {});
});

taskHandlers.hears("📋 Мои задачи", showMyTasks);
taskHandlers.command("mytasks", showMyTasks);
taskHandlers.hears("➕ Новая задача", (ctx) => ctx.conversation.enter("newTask"));
taskHandlers.command("newtask", (ctx) => ctx.conversation.enter("newTask"));
taskHandlers.hears("📤 Назначить задачу", (ctx) => ctx.conversation.enter("assignTask"));
taskHandlers.command("assign", (ctx) => ctx.conversation.enter("assignTask"));

taskHandlers.callbackQuery(/^edit_task_(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.conversation.enter("editTask", ctx.match[1]);
});
