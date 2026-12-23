import { InlineKeyboard } from "grammy";
import { addDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { deleteMessage, explainWith } from "../utils/dialog";

const MAX_PAUSE_DAYS = 365;

export async function pauseConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);

  const prompt = await ctx.reply("На сколько дней поставить паузу? (просто число)\n(или напиши /menu, чтобы отменить)", {
    reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel_flow"),
  });

  let days = 0;
  while (!days) {
    const response = await conversation.waitUntil(
      (c) => Boolean(c.message?.text) || c.callbackQuery?.message?.message_id === prompt.message_id,
      { otherwise: explainWith("Напиши число дней или нажми «Отмена».") },
    );
    if (response.callbackQuery) {
      await response.answerCallbackQuery().catch(() => {});
      await deleteMessage(ctx, prompt.message_id);
      await ctx.reply("❌ Отменено.");
      return;
    }
    const text = response.message!.text!.trim();
    const value = /^\d+$/.test(text) ? Number(text) : 0;
    if (value >= 1 && value <= MAX_PAUSE_DAYS) days = value;
    else await ctx.reply(`Введи число дней от 1 до ${MAX_PAUSE_DAYS}, например 3:`);
  }

  await deleteMessage(ctx, prompt.message_id);
  const now = new Date(await conversation.now());
  const pausedUntil = addDays(now, days);
  await conversation.external(async () => {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { pausedUntil } }),
      // Новая пауза заменяет ещё не закончившуюся
      prisma.pause.updateMany({ where: { userId: user.id, endsAt: { gt: now } }, data: { endsAt: now } }),
      prisma.pause.create({ data: { userId: user.id, startedAt: now, endsAt: pausedUntil } }),
    ]);
  });

  const date = formatInTimeZone(pausedUntil, user.timezone, "dd.MM.yyyy");
  await ctx.reply(`🏖 Ок, до ${date} не буду тебя беспокоить. Вернёшься раньше — напиши /unpause.`);
}
