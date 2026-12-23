import { InlineKeyboard } from "grammy";
import { escapeHtml, prisma, toDateStr } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { notifyAboutAbsence } from "../services/notify";
import {
  formatDraft, isCancelWord, parseAbsenceWithGemini, shiftDraft, toAbsenceData, toDraft, validateAbsence,
  type AbsenceValidation,
} from "../utils/absences";
import { askButtons, confirm, deleteMessage, waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH } from "../utils/text";

export interface ManageAbsenceArgs {
  /** smart: изменение по уже написанному тексту `smartText` */
  action: "resched" | "edit" | "del" | "smart";
  absenceId: string;
  smartText?: string;
}

export async function manageAbsenceConversation(
  conversation: MyConversation,
  ctx: DialogContext,
  { action, absenceId, smartText }: ManageAbsenceArgs,
) {
  const absence = await conversation.external(() =>
    prisma.absence.findUnique({ where: { id: absenceId }, include: { user: true } }));

  if (!absence || absence.status !== "ACTIVE") {
    await ctx.reply("Это меню уже неактуально (отсутствие удалено или завершено).");
    return;
  }

  const { user } = absence;
  const userName = escapeHtml(user.name);
  const current = toDraft(absence, user.timezone);
  const oldDescription = formatDraft(current);

  if (action === "del") {
    if (!(await confirm(conversation, ctx, `Точно удалить отсутствие (${oldDescription})?`, "✅ Удалить"))) return;
    await conversation.external(() =>
      prisma.absence.updateMany({ where: { id: absenceId }, data: { status: "CANCELLED" } }));
    await ctx.reply("✅ Отсутствие удалено, возвращаю расписание.");
    await conversation.external(() =>
      notifyAboutAbsence(user.id, `↩️ <b>${userName}</b> отменил(а) ранее заявленное отсутствие (было: ${oldDescription}).`));
    return;
  }

  let userInput = action === "smart" ? smartText : undefined;
  let shiftDays = 0;

  if (action === "resched") {
    const keyboard = new InlineKeyboard()
      .text("+1 день", "shift_1").text("+1 неделя", "shift_7").row()
      .text("Указать даты", "custom").row()
      .text("❌ Отмена", "cancel");
    const choice = await askButtons(conversation, ctx, `На какие даты перенести?\nБыло: ${oldDescription}`, keyboard);
    if (choice === "cancel") {
      await ctx.reply("❌ Отменено.");
      return;
    }
    if (choice.startsWith("shift_")) shiftDays = Number(choice.replace("shift_", ""));
  }

  if (!userInput && !shiftDays) {
    await ctx.reply(action === "resched"
      ? "Напиши новые даты (или напиши «отмена»):"
      : "Напиши, что изменить (например, «добавить время с 14 до 16» или «на весь день»):\n(или напиши «отмена»)");
    userInput = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
    if (isCancelWord(userInput)) {
      await ctx.reply("❌ Отменено.");
      return;
    }
  }

  const now = new Date(await conversation.now());
  let result: AbsenceValidation;
  if (shiftDays) {
    result = validateAbsence(shiftDraft(current, shiftDays), toDateStr(now, user.timezone));
  } else {
    const waitMessage = await ctx.reply("⏳ Применяю изменения...");
    result = await conversation.external(async () => {
      try {
        return await parseAbsenceWithGemini(userInput!, now, user.timezone, current);
      } catch (error) {
        console.warn("Не удалось разобрать изменение отсутствия:", error);
        return { ok: false, reason: "UNCLEAR" } as const;
      }
    });
    await deleteMessage(ctx, waitMessage.message_id);
  }

  if (!result.ok) {
    await ctx.reply(result.reason === "PAST"
      ? "Эта дата уже прошла. Перенос отменён."
      : "Не понял, как применить изменения. Попробуй ещё раз.");
    return;
  }

  const newDescription = formatDraft(result.draft);
  if (!(await confirm(conversation, ctx, `Было: ${oldDescription}\nСтанет: ${newDescription}`, "✅ Изменить"))) return;

  // Причину модель может потерять, поэтому без новой оставляем прежнюю
  const data = { ...toAbsenceData(result.draft, user.timezone), reason: result.draft.reason ?? current.reason };
  const { count } = await conversation.external(() =>
    prisma.absence.updateMany({ where: { id: absenceId, status: "ACTIVE" }, data }));
  if (count === 0) {
    await ctx.reply("Это отсутствие уже отменено, менять нечего.");
    return;
  }

  await ctx.reply(`Готово: ${newDescription} 👌`);
  await conversation.external(() =>
    notifyAboutAbsence(user.id, `🏖 <b>${userName}</b> изменил(а) отсутствие.\nБыло: ${oldDescription}\nСтало: ${newDescription}`));
}
