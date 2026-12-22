import { Composer } from "grammy";
import { Prisma, prisma } from "@standup/shared";
import type { MyContext } from "../context";
import { getMainMenuKeyboard } from "../menu";
import { markBotUnblocked } from "../services/notify";

export const generalHandlers = new Composer<MyContext>();

// Единственная команда без проверки доступа, поэтому ctx.user здесь не заполнен
generalHandlers.command("start", async (ctx) => {
  if (!ctx.from) return;
  const telegramId = ctx.from.id;
  const token = ctx.match.trim();
  const linked = await prisma.user.findUnique({ where: { telegramId } });
  const invited = token ? await prisma.user.findUnique({ where: { inviteToken: token } }) : null;

  if (linked) {
    if (!linked.isActive) return ctx.reply("Твой доступ к боту отключён. Обратись к администратору.");
    await markBotUnblocked(telegramId);
    const greeting = invited && invited.id !== linked.id
      ? `Этот Telegram уже привязан к сотруднику «${linked.name}», поэтому чужое приглашение не принято. Если это ошибка, обратись к администратору.`
      : "С возвращением! Вот меню 👇";
    return ctx.reply(greeting, { reply_markup: getMainMenuKeyboard(linked.isAdmin) });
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
    reply_markup: getMainMenuKeyboard(invited.isAdmin),
  });
});

generalHandlers.command("menu", (ctx) =>
  ctx.reply("Вот меню 👇", { reply_markup: getMainMenuKeyboard(ctx.user.isAdmin) }));

generalHandlers.hears("❓ Помощь", async (ctx) => {
  let text = "🤖 <b>Что я умею:</b>\n\n➕ <b>Новая задача</b> — быстро добавить таск в проект\n📂 <b>Новый проект</b> — создать проект\n📋 <b>Мои задачи</b> — посмотреть открытые таски\n📁 /myprojects — список твоих проектов\n🏖 /absence — сообщить об отсутствии\n🙋 <b>Мои отсутствия</b> — посмотреть и изменить отсутствия\n📝 <b>Итоги дня</b> — рассказать, что сделано за день, голосом или текстом (можно в любое время, не дожидаясь вечера)\n\nА ещё я буду присылать опросы по расписанию!";
  if (ctx.user.isAdmin) {
    text += "\n\n👑 <b>Админу:</b>\n🆕 <b>Новый вопрос</b> — создать опрос\n📊 <b>Отчёты</b> — сгенерировать отчёт\n📤 <b>Назначить задачу</b> — поручить таск коллеге.";
  }
  await ctx.reply(text, { parse_mode: "HTML", reply_markup: getMainMenuKeyboard(ctx.user.isAdmin) });
});

generalHandlers.command("unpause", async (ctx) => {
  await prisma.user.update({ where: { id: ctx.user.id }, data: { pausedUntil: null } });
  await ctx.reply("✅ Пауза снята, снова на связи.", { reply_markup: getMainMenuKeyboard(ctx.user.isAdmin) });
});
