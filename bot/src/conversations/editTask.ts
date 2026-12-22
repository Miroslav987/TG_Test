import { InlineKeyboard } from "grammy";
import { prisma, type TaskStatus } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { askButtons, waitForText } from "../utils/dialog";
import { MAX_TITLE_LENGTH, truncate } from "../utils/text";

export async function editTaskConversation(conversation: MyConversation, ctx: DialogContext, taskId: string) {
  const task = await conversation.external(() =>
    prisma.task.findUnique({ where: { id: taskId }, include: { project: true } }));
  if (!task) {
    await ctx.reply("Задача не найдена или уже удалена.");
    return;
  }

  const update = async (data: { title?: string; status?: TaskStatus }) => {
    const { count } = await conversation.external(() => prisma.task.updateMany({ where: { id: taskId }, data }));
    await ctx.reply(count > 0 ? "✅ Задача обновлена" : "Задача не найдена или уже удалена.");
  };

  const actionKeyboard = new InlineKeyboard()
    .text("📝 Изменить текст", "edit_text").row()
    .text("🔄 Изменить статус", "edit_status").row()
    .text("❌ Отмена", "cancel");
  const action = await askButtons(
    conversation, ctx,
    `Что изменить в задаче «${truncate(task.title, MAX_TITLE_LENGTH)}» (${task.project?.name ?? "личная"})?`,
    actionKeyboard,
  );

  if (action === "edit_text") {
    await ctx.reply("Введи новый текст задачи:\n(или напиши /menu, чтобы отменить)");
    await update({ title: await waitForText(conversation, ctx, MAX_TITLE_LENGTH) });
    return;
  }

  if (action === "edit_status") {
    const statusKeyboard = new InlineKeyboard()
      .text("TODO (К выполнению)", "TODO").row()
      .text("IN_PROGRESS (В процессе)", "IN_PROGRESS").row()
      .text("⛔ BLOCKED (Заблокирована)", "BLOCKED").row()
      .text("DONE (Выполнено)", "DONE").row()
      .text("❌ Отмена", "cancel");
    const status = await askButtons(conversation, ctx, "Выбери новый статус:", statusKeyboard);
    if (status !== "cancel") {
      await update({ status: status as TaskStatus });
      return;
    }
  }

  await ctx.reply("❌ Отменено.");
}
