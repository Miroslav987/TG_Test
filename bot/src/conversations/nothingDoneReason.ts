import { prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH } from "../utils/text";

export async function nothingDoneReasonConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);

  await ctx.reply("Понял. Можешь коротко написать, почему сегодня не было активности? (или просто напиши \"-\", если без причины)\n(или напиши /menu, чтобы отменить)");
  const reason = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);

  await conversation.external(() =>
    prisma.checkIn.create({
      data: { userId: user.id, type: "EVENING", answers: { create: { userId: user.id, value: reason } } },
    }));

  await ctx.reply("✅ Записал, спасибо. Хорошего вечера.");
}
