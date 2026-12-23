import { InlineKeyboard } from "grammy";
import { blockerKeyboard, escapeHtml, isReachable, prisma, sendTelegramMessage } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH } from "../utils/text";

/** Переписка о том, что мешает задаче: ответ уходит второй стороне и остаётся в комментариях. */
export async function answerBlockerConversation(conversation: MyConversation, ctx: DialogContext, blockerId: string) {
  const user = await conversation.external((outer) => outer.user);
  const blocker = await conversation.external(() =>
    prisma.blocker.findUnique({ where: { id: blockerId }, include: { task: true, helper: true, reportedBy: true } }));

  if (!blocker || blocker.resolvedAt) {
    await ctx.reply("Это препятствие уже снято, отвечать не нужно.");
    return;
  }
  const isHelper = blocker.helperId === user.id;
  if (!isHelper && blocker.reportedById !== user.id) {
    await ctx.reply("Ответить могут только автор и тот, кого попросили помочь.");
    return;
  }

  await ctx.reply(`Напиши ответ по задаче «${blocker.task.title}»:\n(или напиши /menu, чтобы отменить)`);
  const text = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);

  const recipient = isHelper ? blocker.reportedBy : blocker.helper;
  const delivered = await conversation.external(async () => {
    // Задачу могли удалить, пока человек писал
    if ((await prisma.task.count({ where: { id: blocker.taskId } })) > 0) {
      await prisma.taskComment.create({ data: { taskId: blocker.taskId, authorId: user.id, text } });
    }
    if (!recipient || !isReachable(recipient)) return false;
    return sendTelegramMessage(
      recipient.telegramId!,
      `💬 <b>${escapeHtml(user.name)}</b> по задаче «${escapeHtml(blocker.task.title)}»:\n${escapeHtml(text)}`,
      blockerKeyboard(blockerId),
    );
  });
  await ctx.reply(
    delivered ? `✅ Отправил: ${recipient!.name}.` : "✅ Записал в комментарии к задаче. ⚠️ Отправить сообщение в Telegram не получилось.",
    { reply_markup: new InlineKeyboard().text("✅ Препятствие снято", `blk_done_${blockerId}`) },
  );
}
