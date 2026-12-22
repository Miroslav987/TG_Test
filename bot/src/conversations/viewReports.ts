import { InlineKeyboard } from "grammy";
import { generateEmployeeReport, getPeriodStart, prisma, type ReportPeriod } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { askButtons, deleteMessage, pickOne } from "../utils/dialog";
import { MAX_MESSAGE_LENGTH } from "../utils/text";

export async function viewReportsConversation(conversation: MyConversation, ctx: DialogContext) {
  const admin = await conversation.external((outer) => outer.user);
  if (!admin.isAdmin) {
    await ctx.reply("⛔ Эта команда доступна только администраторам.");
    return;
  }

  const activeUsers = await conversation.external(() =>
    prisma.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }));

  const employee = await pickOne(conversation, ctx, {
    prompt: "Выбери сотрудника:",
    items: activeUsers.map(({ id, name }) => ({ id, label: name })),
  });
  if (!employee) return;

  const period = await askButtons(
    conversation, ctx, `Отчёт по ${employee.label} — за какой период?`,
    new InlineKeyboard()
      .text("Сегодня", "today").row()
      .text("Эта неделя", "week").row()
      .text("Этот месяц", "month").row()
      .text("❌ Отмена", "cancel_flow"),
  );
  if (period === "cancel_flow") {
    await ctx.reply("❌ Отменено.");
    return;
  }

  const waitMessage = await ctx.reply("⏳ Генерирую отчёт, анализирую чек-ины и задачи... Это может занять несколько секунд.");

  // Границы дня считаем в поясе сотрудника, о котором отчёт
  const { timezone } = activeUsers.find((user) => user.id === employee.id)!;
  const now = new Date(await conversation.now());
  const startDate = getPeriodStart(period as ReportPeriod, now, timezone);

  const content = await conversation.external(async () => {
    try {
      const report = await generateEmployeeReport(employee.id, startDate, now, timezone);
      await prisma.report.create({ data: { userId: employee.id, content: report } });
      return report;
    } catch (error) {
      console.error("Не удалось подготовить отчёт:", error);
      return null;
    }
  });
  await deleteMessage(ctx, waitMessage.message_id);

  if (content === null) {
    await ctx.reply("Не получилось подготовить отчёт: возможно, сотрудника только что удалили. Попробуй ещё раз.");
    return;
  }

  for (let start = 0; start < content.length; start += MAX_MESSAGE_LENGTH) {
    const chunk = content.slice(start, start + MAX_MESSAGE_LENGTH);
    try {
      await ctx.reply(chunk, { parse_mode: "Markdown" });
    } catch {
      // Разметка от модели бывает некорректной, тогда отправляем простым текстом
      await ctx.reply(chunk);
    }
  }
}
