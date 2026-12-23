import { Composer } from "grammy";
import { actorInclude, isManager, Prisma, prisma, webAppRow } from "@standup/shared";
import type { MyContext } from "../context";
import { getMainMenuKeyboard } from "../menu";
import { markBotUnblocked } from "../services/notify";
import { MAX_PROJECT_NAME_LENGTH, truncate } from "../utils/text";

export const generalHandlers = new Composer<MyContext>();

/**
 * Первый запуск: человек с Telegram ID из ADMIN_TELEGRAM_ID становится админом.
 * Работает, только пока в системе нет ни одного админа, который может войти.
 */
async function claimFirstAdmin(telegramId: number, firstName: string) {
  if (process.env.ADMIN_TELEGRAM_ID?.trim() !== String(telegramId)) return null;
  const admins = await prisma.user.count({ where: { isAdmin: true, isActive: true, telegramId: { not: null } } });
  if (admins > 0) return null;
  return prisma.user.upsert({
    where: { telegramId },
    create: { telegramId, name: truncate(firstName.trim() || "Администратор", MAX_PROJECT_NAME_LENGTH), isAdmin: true },
    update: { isAdmin: true, isActive: true, botBlockedAt: null },
    include: actorInclude,
  });
}

// Единственная команда без проверки доступа, поэтому ctx.user здесь не заполнен
generalHandlers.command("start", async (ctx) => {
  if (!ctx.from) return;
  const telegramId = ctx.from.id;
  const token = ctx.match.trim();

  const firstAdmin = await claimFirstAdmin(telegramId, ctx.from.first_name);
  if (firstAdmin) {
    return ctx.reply(`Привет, ${firstAdmin.name}! Ты первый администратор. Войди на сайт через Telegram и добавь сотрудников.`, {
      reply_markup: getMainMenuKeyboard(firstAdmin),
    });
  }

  const linked = await prisma.user.findUnique({ where: { telegramId }, include: actorInclude });
  const invited = token ? await prisma.user.findUnique({ where: { inviteToken: token }, include: actorInclude }) : null;

  if (linked) {
    if (!linked.isActive) return ctx.reply("Твой доступ к боту отключён. Обратись к администратору.");
    await markBotUnblocked(telegramId);
    const greeting = invited && invited.id !== linked.id
      ? `Этот Telegram уже привязан к сотруднику «${linked.name}», поэтому чужое приглашение не принято. Если это ошибка, обратись к администратору.`
      : "С возвращением! Вот меню 👇";
    return ctx.reply(greeting, { reply_markup: getMainMenuKeyboard(linked) });
  }

  if (!token) return ctx.reply("Привет! Для использования бота нужна ссылка-приглашение.");
  if (!invited) return ctx.reply("Неверный или устаревший токен.");
  if (!invited.isActive) return ctx.reply("Твой доступ к боту отключён. Обратись к администратору.");

  try {
    // Токен в условии: одну ссылку не смогут использовать двое одновременно
    await prisma.user.update({
      where: { id: invited.id, inviteToken: token },
      data: { telegramId, inviteToken: null, botBlockedAt: null },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025"].includes(error.code)) {
      return ctx.reply("Приглашение уже использовано. Попроси у администратора новую ссылку.");
    }
    throw error;
  }
  await ctx.reply(`Отлично, ${invited.name}! Твой Telegram привязан. Я буду писать тебе по расписанию.`, {
    reply_markup: getMainMenuKeyboard(invited),
  });
});

generalHandlers.command("menu", (ctx) =>
  ctx.reply("Вот меню 👇", { reply_markup: getMainMenuKeyboard(ctx.user) }));

generalHandlers.command("app", async (ctx) => {
  const inline_keyboard = webAppRow("📱 Открыть", "/my-tasks");
  if (inline_keyboard.length === 0) await ctx.reply("Приложение ещё не настроено. Сообщи администратору.");
  else await ctx.reply("Задачи, доска и календарь прямо в Telegram 👇", { reply_markup: { inline_keyboard } });
});

export async function showHelp(ctx: MyContext) {
  const lines = [
    "🤖 <b>Что я умею:</b>",
    "",
    "💬 Просто напиши или надиктуй: «сделать макет до пятницы», «завтра выходной», «покажи мои задачи».",
    "",
    "➕ <b>Новая задача</b> — добавить задачу, можно сразу со сроком",
    "📋 <b>Мои задачи</b> — закрыть, изменить, отметить, что мешает",
    "📂 <b>Новый проект</b> — создать проект",
    "📁 /myprojects — список твоих проектов",
    "🌅 /plan — составить план на день",
    "📝 <b>Итоги дня</b> — рассказать, что сделано, голосом или текстом, в любое время",
    "🏖 /absence — сообщить об отсутствии",
    "🙋 <b>Мои отсутствия</b> — посмотреть и изменить отсутствия",
    "📱 /app — задачи, доска и календарь прямо в Telegram",
    "🔎 /ask — спросить о своей работе: «что я делал на прошлой неделе?»",
    "⏸ /pause и /unpause — поставить сообщения на паузу и снять её",
    "",
    "Ещё я напоминаю о сроках и присылаю опросы по расписанию.",
  ];
  if (isManager(ctx.user)) {
    lines.push(
      "",
      ctx.user.isAdmin ? "👑 <b>Админу:</b>" : "👔 <b>Руководителю проекта:</b>",
      "📤 <b>Назначить задачу</b> — поручить задачу коллеге",
      "🗞 <b>Сводка дня</b> — кто сдал отчёт, что заблокировано и просрочено",
      "🔎 Спроси меня о команде: «чем занимался Азамат на прошлой неделе?»",
    );
  }
  if (ctx.user.isAdmin) {
    lines.push("🆕 <b>Новый вопрос</b> — создать опрос", "📊 <b>Отчёты</b> — сгенерировать отчёт по сотруднику");
  }
  await ctx.reply(lines.join("\n"), { parse_mode: "HTML", reply_markup: getMainMenuKeyboard(ctx.user) });
}

generalHandlers.hears("❓ Помощь", showHelp);
generalHandlers.command("help", showHelp);

generalHandlers.command("unpause", async (ctx) => {
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: ctx.user.id }, data: { pausedUntil: null } }),
    prisma.pause.updateMany({ where: { userId: ctx.user.id, endsAt: { gt: now } }, data: { endsAt: now } }),
  ]);
  await ctx.reply("✅ Пауза снята, снова на связи.", { reply_markup: getMainMenuKeyboard(ctx.user) });
});
