"use server";
import { notifyProjectTeam, notifyTasksHandedOver, prisma } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { list, NO_TITLE, NOT_AVAILABLE, text } from "../lib/form";
import { CHOOSE_HAND_OVER, handOver, readHandOver } from "../lib/handOver";

// Состав и настройки проектов меняет только админ. Действия с задачами лежат в tasks.ts

const MAX_NAME_LENGTH = 100;

/** Команда из формы. Руководить проектом может только его участник. */
async function readTeam(formData: FormData) {
  const users = await prisma.user.findMany({ where: { id: { in: list(formData, "userIds") } }, select: { id: true } });
  const memberIds = users.map(({ id }) => id);
  return { memberIds, managerIds: list(formData, "managerIds").filter((id) => memberIds.includes(id)) };
}

const toIds = (ids: string[]) => ids.map((id) => ({ id }));

export async function createProject(formData: FormData) {
  const admin = await requireAdmin();
  const name = text(formData, "name", MAX_NAME_LENGTH);
  if (!name) return NO_TITLE;
  const team = await readTeam(formData);
  await prisma.project.create({
    data: { name, users: { connect: toIds(team.memberIds) }, managers: { connect: toIds(team.managerIds) } },
  });
  await notifyProjectTeam(name, team, admin.id);
  revalidatePath("/", "layout");
}

/** Сохраняет название и всю команду сразу. Пишет только тем, для кого что-то изменилось. */
export async function updateProject(formData: FormData) {
  const admin = await requireAdmin();
  const id = text(formData, "projectId");
  const name = text(formData, "name", MAX_NAME_LENGTH);
  if (!name) return NO_TITLE;
  const project = id && await prisma.project.findUnique({
    where: { id }, include: { users: { select: { id: true } }, managers: { select: { id: true } } },
  });
  if (!project) return NOT_AVAILABLE;

  const { memberIds, managerIds } = await readTeam(formData);
  const removedIds = project.users.map((user) => user.id).filter((userId) => !memberIds.includes(userId));
  const tasksLeft = { projectId: project.id, assigneeId: { in: removedIds } };
  const target = readHandOver(formData);
  // Пока окно было открыто, уходящему могли поручить новую задачу
  if (!target && await prisma.task.count({ where: { ...tasksLeft, status: { not: "DONE" } } })) return CHOOSE_HAND_OVER;
  if (target?.userId && !memberIds.includes(target.userId)) return "Передать задачи можно только участнику проекта.";

  const handedOver = await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: project.id },
      data: { name, users: { set: toIds(memberIds) }, managers: { set: toIds(managerIds) } },
    });
    return handOver(tasksLeft, target, admin.id, tx);
  });

  const isNew = (before: { id: string }[]) => (userId: string) => !before.some((user) => user.id === userId);
  await notifyProjectTeam(name, { memberIds: memberIds.filter(isNew(project.users)), managerIds: managerIds.filter(isNew(project.managers)) }, admin.id);
  if (target?.userId) await notifyTasksHandedOver(handedOver, admin);
  revalidatePath("/", "layout");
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
