import { escapeHtml, prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { notifyAboutAbsence } from "../services/notify";
import {
  absenceKeyboard, formatDraft, isCancelWord, parseAbsenceWithGemini, toAbsenceData, type AbsenceDraft,
} from "../utils/absences";
import { confirm, deleteMessage, waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH } from "../utils/text";

export async function absenceConversation(conversation: MyConversation, ctx: DialogContext, initialText?: string) {
  const user = await conversation.external((outer) => outer.user);

  if (!initialText) await ctx.reply("Напиши, когда и на сколько тебя не будет — например «завтра выходной» или «отойду с 14 до 16».\n(или напиши «отмена»)");

  let draft: AbsenceDraft | undefined;
  let nextText = initialText;
  while (!draft) {
    const text = nextText ?? await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
    nextText = undefined;
    if (isCancelWord(text)) {
      await ctx.reply("❌ Отменено.");
      return;
    }

    const waitMessage = await ctx.reply("⏳ Анализирую...");
    const parsed = await conversation.external(async () => {
      try {
        return await parseAbsenceWithGemini(text, new Date(), user.timezone);
      } catch (error) {
        console.warn("Не удалось разобрать отсутствие:", error);
        return { ok: false, reason: "UNCLEAR" } as const;
      }
    });
    await deleteMessage(ctx, waitMessage.message_id);

    if (parsed.ok) draft = parsed.draft;
    else if (parsed.reason === "PAST") await ctx.reply("Эта дата уже прошла. Выбери другую (или напиши «отмена»):");
    else await ctx.reply("Не разобрал даты, попробуй написать конкретнее (или напиши «отмена»):");
  }

  const description = formatDraft(draft);
  if (!(await confirm(conversation, ctx, `Правильно понял: ${description}?`))) return;

  const data = { ...toAbsenceData(draft, user.timezone), userId: user.id };
  const absenceId = await conversation.external(async () => (await prisma.absence.create({ data })).id);

  const reason = escapeHtml(draft.reason ?? "не указана");
  const notified = await conversation.external(() => notifyAboutAbsence(
    user.id, `🏖 <b>${escapeHtml(user.name)}</b> указал(а) отсутствие:\n${description}.`, `Причина: ${reason}.`));

  await ctx.reply(`✅ Записал: ${description}. ${notified}`.trim(), { reply_markup: absenceKeyboard(absenceId) });
}
