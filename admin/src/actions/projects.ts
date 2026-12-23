"use server";
import { escapeHtml, prisma, sendTelegramMessage } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { NO_TITLE, NOT_AVAILABLE, text } from "../lib/form";

// Состав и настройки проектов меняет только админ. Действия с задачами лежат в tasks.ts

const MAX_NAME_LENGTH = 100;

export async function createProject(formData: FormData) {
  await requireAdmin();
  const name = text(formData, "name", MAX_NAME_LENGTH);
  if (!name) return NO_TITLE;
  await prisma.project.create({ data: { name } });
  revalidatePath("/projects");
}

export async function addUserToProject(formData: FormData) {
  await requireAdmin();
  const projectId = text(formData, "projectId");
  const userId = text(formData, "userId");
  if (!projectId || !userId) return "Выбери сотрудника.";

  const project = await prisma.project.update({
    where: { id: projectId },
    data: { users: { connect: { id: userId } } },
  });
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user?.telegramId) {
    await sendTelegramMessage(user.telegramId, `📂 Тебя добавили в проект «<b>${escapeHtml(project.name)}</b>»`);
  }
  revalidatePath("/projects");
}

/** Руководить проектом может только его участник, поэтому вместе с участием снимаем и руководство. */
export async function removeUserFromProject(formData: FormData) {
  await requireAdmin();
  const projectId = text(formData, "projectId");
  const userId = text(formData, "userId");
  if (!projectId || !userId) return "Выбери сотрудника.";
  await prisma.project.update({
    where: { id: projectId },
    data: { users: { disconnect: { id: userId } }, managers: { disconnect: { id: userId } } },
  });
  revalidatePath("/projects");
}

export async function toggleProjectManager(formData: FormData) {
  await requireAdmin();
  const projectId = text(formData, "projectId");
  const userId = text(formData, "userId");
  if (!projectId || !userId) return "Выбери сотрудника.";
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { managers: { where: { id: userId } }, users: { where: { id: userId } } },
  });
  if (!project || project.users.length === 0) return NOT_AVAILABLE;

  const appoint = project.managers.length === 0;
  await prisma.project.update({
    where: { id: projectId },
    data: { managers: appoint ? { connect: { id: userId } } : { disconnect: { id: userId } } },
  });
  const [user] = project.users;
  if (appoint && user.telegramId) {
    await sendTelegramMessage(
      user.telegramId,
      `👔 Теперь ты руководишь проектом «<b>${escapeHtml(project.name)}</b>»: можешь назначать задачи и получать сводку дня. Открой /menu, чтобы увидеть новые кнопки.`,
    );
  }
  revalidatePath("/projects");
}

export async function toggleProjectStatus(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "projectId");
  if (!id) return NOT_AVAILABLE;
  await prisma.project.update({ where: { id }, data: { isActive: formData.get("isActive") !== "true" } });
  revalidatePath("/projects");
}

export async function deleteProject(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "projectId");
  if (!id) return NOT_AVAILABLE;
  try {
    // Перепроверяем на сервере
    const project = await prisma.project.findUnique({
      where: { id },
      include: { _count: { select: { tasks: true, reports: true } } },
    });
    if (!project) return NOT_AVAILABLE;
    if (project._count.tasks > 0 || project._count.reports > 0) return "В проекте уже есть задачи или отчёты. Перенеси его в архив.";
    await prisma.project.delete({ where: { id } });
  } catch (error) {
    console.error("Ошибка удаления проекта:", error);
    return "Не удалось удалить проект. Перенеси его в архив.";
  }
  revalidatePath("/projects");
}
