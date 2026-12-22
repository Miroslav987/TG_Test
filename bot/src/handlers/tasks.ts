import { Composer, InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import { escapeHtml, prisma, type User } from "@standup/shared";
import type { MyContext } from "../context";
import { MAX_MESSAGE_LENGTH, truncate } from "../utils/text";

/** Быстрые кнопки: не открывают диалог и работают, не прерывая уже начатый. */
export const taskActions = new Composer<MyContext>();
export const taskHandlers = new Composer<MyContext>();

const PAGE_SIZE = 8;
const MAX_LIST_TITLE_LENGTH = 200;
const NO_PROJECT = "Без проекта";

async function renderTaskList(user: User, requestedPage: number) {
  const tasks = await prisma.task.findMany({
    where: { status: { not: "DONE" }, OR: [{ assigneeId: user.id }, { assigneeId: null, createdById: user.id }] },
    include: { project: true },
    orderBy: { createdAt: "asc" },
  });
  if (tasks.length === 0) return { text: "У тебя сейчас нет открытых задач 🎉", keyboard: new InlineKeyboard() };

  // Проекты по алфавиту, личные задачи в конце. Сортировка устойчивая, порядок внутри проекта сохраняется
  tasks.sort((a, b) => {
    if (a.projectId === b.projectId) return 0;
    if (!a.project || !b.project) return a.project ? -1 : 1;
    return a.project.name.localeCompare(b.project.name) || a.project.id.localeCompare(b.project.id);
  });

  const pageCount = Math.ceil(tasks.length / PAGE_SIZE);
  const page = Math.min(requestedPage, pageCount - 1);
  const start = page * PAGE_SIZE;
  const lines: string[] = [];
  const keyboard = new InlineKeyboard();

  tasks.slice(start, start + PAGE_SIZE).forEach((task, index, visible) => {
    if (index === 0 || visible[index - 1].projectId !== task.projectId) {
      const icon = task.project ? "📂" : "📋";
      lines.push(`${lines.length ? "\n" : ""}${icon} <b>${escapeHtml(truncate(task.project?.name ?? NO_PROJECT, 100))}</b>:`);
    }
    const number = start + index + 1;
    lines.push(`${number}. ${escapeHtml(truncate(task.title, MAX_LIST_TITLE_LENGTH))} [${task.status}]`);
    keyboard
      .text(`✏️ Редактировать ${number}`, `edit_task_${task.id}`)
      .text(`🗑️ Удалить ${number}`, `delete_task_${task.id}:${page}`).row();
  });

  if (page > 0) keyboard.text("⬅️ Назад", `tasks_page_${page - 1}`);
  if (page < pageCount - 1) keyboard.text("Вперёд ➡️", `tasks_page_${page + 1}`);
  if (pageCount > 1) lines.push(`\nСтраница ${page + 1} из ${pageCount}, всего задач: ${tasks.length}`);
  return { text: lines.join("\n"), keyboard };
}

export async function showMyTasks(ctx: MyContext) {
  const { text, keyboard } = await renderTaskList(ctx.user, 0);
  await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
}

async function refreshTaskList(ctx: MyContext, page: number) {
  const { text, keyboard } = await renderTaskList(ctx.user, page);
  await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: keyboard }).catch(() => {});
}

taskActions.callbackQuery(/^tasks_page_(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await refreshTaskList(ctx, Number(ctx.match[1]));
});

taskActions.callbackQuery(/^delete_task_([^:]+)(?::(\d+))?$/, async (ctx) => {
  const [, id, page] = ctx.match;
  const { count } = await prisma.task.deleteMany({ where: { id } });
  await ctx.answerCallbackQuery(count > 0 ? "Задача удалена" : "Задача уже удалена").catch(() => {});
  // Без номера страницы кнопка из старого сообщения, где была одна задача
  if (page === undefined) await ctx.deleteMessage().catch(() => {});
  else await refreshTaskList(ctx, Number(page));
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
