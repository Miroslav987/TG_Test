import { Composer } from "grammy";
import { escapeHtml, prisma, toDateStr, type User } from "@standup/shared";
import type { MyContext } from "../context";
import { notifyAboutAbsence } from "../services/notify";
import { absenceKeyboard, formatAbsence } from "../utils/absences";

export const absenceActions = new Composer<MyContext>();
export const absenceHandlers = new Composer<MyContext>();

export async function findUpcomingAbsences(user: User) {
  const absences = await prisma.absence.findMany({
    where: { userId: user.id, status: "ACTIVE" },
    orderBy: { startDate: "asc" },
  });
  const today = toDateStr(new Date(), user.timezone);
  return absences.filter((absence) => toDateStr(absence.endDate, user.timezone) >= today);
}

async function showMyAbsences(ctx: MyContext) {
  const absences = await findUpcomingAbsences(ctx.user);
  if (absences.length === 0) return ctx.reply("Отсутствий нет. Напиши, например: завтра выходной");

  await ctx.reply("🙋 Твои активные отсутствия:");
  for (const absence of absences) {
    const reason = absence.reason ? `\nПричина: ${absence.reason}` : "";
    await ctx.reply(formatAbsence(absence, ctx.user.timezone) + reason, { reply_markup: absenceKeyboard(absence.id) });
  }
}

absenceActions.callbackQuery(/^absence_yes_(.+)$/, async (ctx) => {
  await prisma.absence.updateMany({
    where: { id: ctx.match[1], userId: ctx.user.id },
    data: { lastReconfirmedAt: new Date() },
  });
  await ctx.answerCallbackQuery("Ок, продолжаем!").catch(() => {});
  await ctx.editMessageReplyMarkup().catch(() => {});
});

absenceActions.callbackQuery(/^absence_no_(.+)$/, async (ctx) => {
  const { count } = await prisma.absence.updateMany({
    where: { id: ctx.match[1], userId: ctx.user.id, status: "ACTIVE" },
    data: { status: "CANCELLED" },
  });
  await ctx.answerCallbackQuery(count > 0 ? "Понял, снова на связи." : "Отсутствие уже отменено.").catch(() => {});
  await ctx.editMessageReplyMarkup().catch(() => {});
  if (count === 0) return;

  await ctx.reply("✅ Отменил отсутствие, буду снова писать по расписанию.");
  await notifyAboutAbsence(ctx.user.id, `↩️ <b>${escapeHtml(ctx.user.name)}</b> отменил(а) ранее заявленное отсутствие — уже на связи.`);
});

absenceHandlers.command("absence", (ctx) => ctx.conversation.enter("absence"));
absenceHandlers.hears("🙋 Мои отсутствия", showMyAbsences);
absenceHandlers.command("absences", showMyAbsences);
absenceHandlers.command("pause", (ctx) => ctx.conversation.enter("pause"));

absenceHandlers.callbackQuery(/^abs_(resched|edit|del|smart)_(.+)$/, async (ctx) => {
  const [, action, absenceId] = ctx.match;
  await ctx.answerCallbackQuery().catch(() => {});
  const absence = await prisma.absence.findFirst({ where: { id: absenceId, userId: ctx.user.id, status: "ACTIVE" } });
  if (!absence) {
    await ctx.editMessageReplyMarkup().catch(() => {});
    await ctx.reply("Это меню уже неактуально.");
    return;
  }
  const smartText = action === "smart" ? ctx.session.intentText : undefined;
  await ctx.conversation.enter("manageAbsence", { action, absenceId, smartText });
});
