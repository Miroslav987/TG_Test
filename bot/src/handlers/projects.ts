import { Composer, InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import { escapeHtml, prisma } from "@standup/shared";
import type { MyContext } from "../context";
import { notifyAdmins } from "../services/notify";
import { isNotModifiedError } from "../utils/telegramErrors";
import { joinLines } from "../utils/text";

/** Сколько времени после создания проект можно удалить самому. */
const SELF_DELETE_WINDOW_MS = 60 * 60 * 1000;

export const projectActions = new Composer<MyContext>();
export const projectHandlers = new Composer<MyContext>();

export async function showMyProjects(ctx: MyContext) {
  const projects = await prisma.project.findMany({
    where: { isActive: true, users: { some: { id: ctx.user.id } } },
    include: { _count: { select: { tasks: { where: { status: { not: "DONE" } } } } } },
    orderBy: { name: "asc" },
  });
  if (projects.length === 0) return ctx.reply("Ты пока не состоишь ни в одном проекте.");
  const lines = projects.map((project) => `📂 <b>${escapeHtml(project.name)}</b> — ${project._count.tasks} открытых задач`);
  await ctx.reply(joinLines(lines), { parse_mode: "HTML" });
}

projectActions.callbackQuery(/^del_project_(.+)$/, async (ctx) => {
  const projectId = ctx.match[1];
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) {
    await ctx.answerCallbackQuery("Проект не найден").catch(() => {});
    return;
  }

  if (Date.now() - project.createdAt.getTime() > SELF_DELETE_WINDOW_MS) {
    await ctx.answerCallbackQuery().catch(() => {});
    const keyboard = new InlineKeyboard().text("📨 Запросить удаление у администратора", `reqdel_project_${projectId}`);
    await ctx.editMessageReplyMarkup({ reply_markup: keyboard }).catch(() => {});
    await ctx.reply("⏰ Прошёл час с создания — самостоятельно удалить уже нельзя. Можешь отправить запрос администратору.");
    return;
  }

  try {
    await prisma.project.delete({ where: { id: projectId } });
  } catch (error) {
    console.warn("Проект не удалён:", error);
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.reply("Не получилось удалить — по проекту уже есть задачи. Обратись к администратору.");
    return;
  }
  await ctx.answerCallbackQuery("Удалено").catch(() => {});
  await ctx.editMessageText(`🗑 Проект «${project.name}» удалён.`).catch(() => {});
});

projectActions.callbackQuery(/^reqdel_project_(.+)$/, async (ctx) => {
  const project = await prisma.project.findUnique({ where: { id: ctx.match[1] } });
  if (!project) {
    await ctx.answerCallbackQuery("Проект не найден").catch(() => {});
    return;
  }

  try {
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() });
  } catch (error) {
    // Кнопки уже убраны, значит это второе нажатие: не шлём администраторам дубль
    if (isNotModifiedError(error)) {
      await ctx.answerCallbackQuery("Запрос уже отправлен").catch(() => {});
      return;
    }
  }

  await ctx.answerCallbackQuery("Запрос отправлен администратору").catch(() => {});
  const createdAt = formatInTimeZone(project.createdAt, ctx.user.timezone, "dd.MM.yyyy, HH:mm");
  await notifyAdmins(`🗑 <b>Запрос на удаление проекта</b>\n\nПользователь: ${escapeHtml(ctx.user.name)}\nПроект: «${escapeHtml(project.name)}»\nСоздан: ${createdAt}\n\nУдалить можно через админку → Проекты.`);
});

projectHandlers.hears("📁 Мои проекты", showMyProjects);
projectHandlers.command("myprojects", showMyProjects);
projectHandlers.hears("📂 Новый проект", (ctx) => ctx.conversation.enter("newProject"));
projectHandlers.command("newproject", (ctx) => ctx.conversation.enter("newProject"));
