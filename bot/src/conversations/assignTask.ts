import { escapeHtml, prisma, sendTelegramMessage } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { pickOne, pickProject, waitForText } from "../utils/dialog";
import { MAX_TITLE_LENGTH } from "../utils/text";

export async function assignTaskConversation(conversation: MyConversation, ctx: DialogContext) {
  const admin = await conversation.external((outer) => outer.user);
  if (!admin.isAdmin) {
    await ctx.reply("⛔ Эта команда доступна только администраторам.");
    return;
  }

  const activeUsers = await conversation.external(() =>
    prisma.user.findMany({ where: { isActive: true, id: { not: admin.id } }, orderBy: { name: "asc" } }));
  if (activeUsers.length === 0) {
    await ctx.reply("В системе нет активных сотрудников для назначения задачи.");
    return;
  }

  const assignee = await pickOne(conversation, ctx, {
    prompt: "Кому назначить задачу?",
    items: activeUsers.map(({ id, name }) => ({ id, label: name })),
  });
  if (!assignee) return;

  const projects = await conversation.external(() =>
    prisma.project.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }));
  const project = await pickProject(conversation, ctx, "Для какого проекта задача?", projects);
  if (!project) return;

  await ctx.reply("Напиши текст задачи:\n(или напиши /menu, чтобы отменить)");
  const title = await waitForText(conversation, ctx, MAX_TITLE_LENGTH);

  const delivered = await conversation.external(async () => {
    const task = await prisma.task.create({
      data: { title, projectId: project.id, assigneeId: assignee.id, createdById: admin.id, status: "TODO" },
      include: { assignee: true },
    });
    if (!task.assignee?.telegramId) return false;
    return sendTelegramMessage(
      task.assignee.telegramId,
      `📌 <b>Вам назначена новая задача</b>\n${escapeHtml(title)}\n\nОт: ${escapeHtml(admin.name)}\nПроект: ${escapeHtml(project.name)}`,
      [[{ text: "✅ Принял", callback_data: `ack_task_${task.id}` }]],
    );
  });

  const warning = delivered
    ? ""
    : "\n⚠️ Уведомление не доставлено: сотрудник не привязал Telegram или заблокировал бота.";
  await ctx.reply(`✅ Задача успешно назначена на ${assignee.label}.${warning}`);
}
