import { InlineKeyboard } from "grammy";
import { prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { askButtons, deleteMessage, pickMany, pickOne, waitForText } from "../utils/dialog";
import { MAX_MESSAGE_LENGTH, truncate } from "../utils/text";

const MAX_ANSWER_LENGTH = 4000;

export async function customQuestionConversation(
  conversation: MyConversation,
  ctx: DialogContext,
  { questionId, promptMessageId }: { questionId: string; promptMessageId?: number },
) {
  const user = await conversation.external((outer) => outer.user);
  const question = await conversation.external(() => prisma.question.findUnique({ where: { id: questionId } }));

  if (!question) {
    await ctx.reply("Этот вопрос уже удалён, отвечать не нужно.");
    if (promptMessageId) await deleteMessage(ctx, promptMessageId);
    return;
  }

  const prompt = truncate(question.text, MAX_MESSAGE_LENGTH - 100);
  const items = question.options.map((option) => ({ id: option, label: option }));

  // null означает, что человек отменил ответ
  const askAnswer = async (): Promise<string | null> => {
    if (question.type === "YES_NO") {
      const keyboard = new InlineKeyboard().text("✅ Да", "yes").text("❌ Нет", "no").row().text("❌ Отмена", "cancel_flow");
      const choice = await askButtons(conversation, ctx, prompt, keyboard);
      if (choice === "cancel_flow") {
        await ctx.reply("❌ Отменено.");
        return null;
      }
      return choice === "yes" ? "Да" : "Нет";
    }
    if (question.type === "SELECT" && items.length > 0) {
      return (await pickOne(conversation, ctx, { prompt, items }))?.id ?? null;
    }
    if (question.type === "MULTI_SELECT" && items.length > 0) {
      const picked = await pickMany(conversation, ctx, {
        prompt: `${prompt}\n(Можно выбрать несколько вариантов)`,
        items,
        doneLabel: "➡️ Готово (Отправить)",
      });
      if (!picked) return null;
      return picked.map((item) => item.id).join(", ") || "Ничего не выбрано";
    }
    // Сюда же попадают старые вопросы с пустым списком вариантов
    await ctx.reply(`${prompt}\n(или напиши /menu, чтобы отменить)`);
    return waitForText(conversation, ctx, MAX_ANSWER_LENGTH);
  };

  const answer = await askAnswer();
  if (answer === null) {
    if (promptMessageId) await deleteMessage(ctx, promptMessageId);
    return;
  }

  const saved = await conversation.external(async () => {
    // Вопрос могли удалить, пока человек отвечал
    if ((await prisma.question.count({ where: { id: questionId } })) === 0) return false;
    await prisma.answer.create({ data: { userId: user.id, questionId, value: answer } });
    return true;
  });
  await ctx.reply(saved ? "✅ Ответ сохранен, спасибо!" : "Этот вопрос уже удалён, отвечать не нужно.");
  if (promptMessageId) await deleteMessage(ctx, promptMessageId);
}
