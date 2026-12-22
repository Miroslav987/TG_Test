import { Composer } from "grammy";
import type { MyContext } from "../context";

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

surveyHandlers.hears("📝 Итоги дня", (ctx) => ctx.conversation.enter("evening"));
surveyHandlers.command("endday", (ctx) => ctx.conversation.enter("evening"));
surveyHandlers.hears("🆕 Новый вопрос", (ctx) => ctx.conversation.enter("newQuestion"));
surveyHandlers.command("newquestion", (ctx) => ctx.conversation.enter("newQuestion"));
surveyHandlers.hears("📊 Отчёты", (ctx) => ctx.conversation.enter("viewReports"));
surveyHandlers.command("reports", (ctx) => ctx.conversation.enter("viewReports"));
