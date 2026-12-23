import { Composer } from "grammy";
import { isManager, toDateStr } from "@standup/shared";
import type { MyContext } from "../context";
import { buildDigest, nudgeMissing, sendDigest } from "../services/digest";

/** Чек-ины, опросы и отчёты: кнопки из рассылок планировщика и команды администратора. */
export const surveyHandlers = new Composer<MyContext>();

const CHECK_IN_DIALOGS = {
  start_morning: "morning",
  start_evening: "evening",
  nothing_done: "nothingDoneReason",
} as const;

for (const [button, dialog] of Object.entries(CHECK_IN_DIALOGS)) {
  surveyHandlers.callbackQuery(button, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.deleteMessage().catch(() => {});
    await ctx.conversation.enter(dialog);
  });
}

surveyHandlers.callbackQuery(/^ans_custom_(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.conversation.enter("customQuestion", {
    questionId: ctx.match[1],
    promptMessageId: ctx.callbackQuery.message?.message_id,
  });
});

async function showDigest(ctx: MyContext) {
  if (!isManager(ctx.user)) {
    await ctx.reply("⛔ Сводка доступна администраторам и руководителям проектов.");
    return;
  }
  const digest = await buildDigest(ctx.user, ctx.user.timezone, new Date());
  if (digest) await sendDigest(ctx.api, ctx.user.telegramId!, digest);
  else await ctx.reply("Пока рассказывать не о ком: в твоих проектах нет участников.");
}

surveyHandlers.hears("🗞 Сводка дня", showDigest);
surveyHandlers.command("digest", showDigest);

surveyHandlers.callbackQuery(/^nudge_(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
  const now = new Date();
  if (!isManager(ctx.user) || ctx.match[1] !== toDateStr(now, ctx.user.timezone)) {
    await ctx.answerCallbackQuery({ text: "Эта сводка уже устарела. Открой новую: /digest", show_alert: true }).catch(() => {});
    await ctx.editMessageReplyMarkup().catch(() => {});
    return;
  }
  // Рассылка может занять время, а Telegram ждёт ответа на нажатие недолго
  await ctx.answerCallbackQuery("Отправляю...").catch(() => {});
  await ctx.editMessageReplyMarkup().catch(() => {});
  const sent = await nudgeMissing(ctx.api, ctx.user, now);
  await ctx.reply(sent > 0
    ? `🔔 Напомнил об отчёте. Отправлено сообщений: ${sent}.`
    : "Напоминать некому: отчёты уже сданы или сегодня этим людям уже напоминали.");
});

surveyHandlers.command("plan", (ctx) => ctx.conversation.enter("morning"));
surveyHandlers.hears("📝 Итоги дня", (ctx) => ctx.conversation.enter("evening"));
surveyHandlers.command("endday", (ctx) => ctx.conversation.enter("evening"));
surveyHandlers.hears("🆕 Новый вопрос", (ctx) => ctx.conversation.enter("newQuestion"));
surveyHandlers.command("newquestion", (ctx) => ctx.conversation.enter("newQuestion"));
surveyHandlers.hears("📊 Отчёты", (ctx) => ctx.conversation.enter("viewReports"));
surveyHandlers.command("reports", (ctx) => ctx.conversation.enter("viewReports"));
