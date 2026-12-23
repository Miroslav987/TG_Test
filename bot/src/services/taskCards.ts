import { InlineKeyboard } from "grammy";
import { deadlineToStr, prisma } from "@standup/shared";
import { describeDate } from "../utils/deadline";

/** Сколько времени после создания задачу можно отменить кнопкой. */
export const UNDO_WINDOW_MS = 60 * 60 * 1000;

/** Сообщение о только что созданной задаче: её можно тут же исправить или отменить. */
export async function buildCreatedCard(taskId: string, userId: string) {
  const task = await prisma.task.findUniqueOrThrow({ where: { id: taskId }, include: { project: true } });
  const where = task.project ? `добавлена в проект «${task.project.name}»` : "добавлена (личная)";
  const deadline = task.deadline ? `\n📅 Срок: ${describeDate(deadlineToStr(task.deadline))}` : "";

  const keyboard = new InlineKeyboard();
  if (!task.deadline) keyboard.text("📅 Срок", `task_date_${task.id}`);
  if (!task.project && await prisma.project.count({ where: { isActive: true, users: { some: { id: userId } } } })) {
    keyboard.text("📂 Проект", `task_proj_${task.id}`);
  }
  keyboard.row().text("✏️ Изменить", `edit_task_${task.id}`).text("↩️ Отменить", `undo_task_${task.id}`);
  return { text: `✅ Задача «${task.title}» ${where}${deadline}`, keyboard };
}
