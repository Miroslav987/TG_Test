"use server";
import { randomBytes } from "node:crypto";
import { getSettings, normalizeTime, notifyProjectTeam, notifyTasksHandedOver, prisma, safeTimezone } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { list, NOT_AVAILABLE, text } from "../lib/form";
import { CHOOSE_HAND_OVER, handOver, readHandOver } from "../lib/handOver";

const LAST_ADMIN = "Это единственный администратор. Сначала дай права кому-то ещё.";
const NO_NAME = "Напиши имя сотрудника.";
const NO_SCHEDULE = "Укажи время начала и конца работы.";

const MAX_NAME_LENGTH = 100;
const MAX_NEW_USERS = 100;

/** Имена, роли и проекты видны на многих страницах, поэтому обновляем их все. */
const refresh = () => revalidatePath("/", "layout");

const toIds = (ids: string[]) => ids.map((id) => ({ id }));

/** Без админа, который может войти, управлять системой будет некому. */
async function isLastAdmin(userId: string): Promise<boolean> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, isActive: true, telegramId: { not: null } }, select: { id: true },
  });
  return admins.length === 1 && admins[0].id === userId;
}

/** График и роли из формы. Возвращает null, если время указано неправильно. */
async function readProfile(formData: FormData) {
  const workStart = normalizeTime(text(formData, "workStart") ?? "");
  const workEnd = normalizeTime(text(formData, "workEnd") ?? "");
  if (!workStart || !workEnd) return null;
  const roles = await prisma.role.findMany({ where: { id: { in: list(formData, "roleIds") } }, select: { id: true } });
  return {
    roles,
    schedule: {
      timezone: safeTimezone(text(formData, "timezone") ?? (await getSettings()).timezone),
      workStart,
      workEnd,
      workDays: list(formData, "workDays").map(Number).filter((day) => day >= 1 && day <= 7),
      morningCheckIn: formData.get("morningCheckIn") === "on",
    },
  };
}

/** Один или сразу несколько сотрудников: каждое имя с новой строки, остальное у них общее. */
export async function createUsers(formData: FormData) {
  await requireAdmin();
  const names = String(formData.get("names") ?? "").split("\n").map((name) => name.trim().slice(0, MAX_NAME_LENGTH)).filter(Boolean);
  if (names.length === 0) return NO_NAME;
  if (names.length > MAX_NEW_USERS) return `За один раз можно добавить не больше ${MAX_NEW_USERS} человек.`;
  const profile = await readProfile(formData);
  if (!profile) return NO_SCHEDULE;
  const projects = await prisma.project.findMany({ where: { id: { in: list(formData, "projectIds") } }, select: { id: true } });

  await prisma.$transaction(names.map((name) => prisma.user.create({
    data: {
      name,
      inviteToken: randomBytes(16).toString("base64url"),
      ...profile.schedule,
      roles: { connect: profile.roles },
      projects: { connect: projects },
    },
  })));
  refresh();
}

export async function updateUser(formData: FormData) {
  const admin = await requireAdmin();
  const id = text(formData, "userId");
  const name = text(formData, "name", MAX_NAME_LENGTH);
  if (!name) return NO_NAME;
  const profile = await readProfile(formData);
  if (!profile) return NO_SCHEDULE;
  // Архивных проектов в форме нет, поэтому участие в них не трогаем
  const user = id && await prisma.user.findUnique({ where: { id }, include: { projects: { where: { isActive: true }, select: { id: true } } } });
  if (!user) return NOT_AVAILABLE;

  const projects = await prisma.project.findMany({ where: { isActive: true, id: { in: list(formData, "projectIds") } }, select: { id: true, name: true } });
  const added = projects.filter((project) => !user.projects.some((current) => current.id === project.id));
  const removed = user.projects.filter((project) => !projects.some((chosen) => chosen.id === project.id));
  const stuck = await prisma.task.findFirst({
    where: { assigneeId: user.id, status: { not: "DONE" }, projectId: { in: removed.map((project) => project.id) } }, include: { project: true },
  });
  if (stuck) return `В проекте «${stuck.project!.name}» у сотрудника есть открытые задачи. Убери его из команды на странице «Проекты»: там их можно сразу передать.`;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      name,
      ...profile.schedule,
      roles: { set: profile.roles },
      projects: { connect: toIds(added.map((project) => project.id)), disconnect: removed },
      // Руководить проектом может только его участник
      managedProjects: { disconnect: removed },
    },
  });
  for (const project of added) await notifyProjectTeam(project.name, { memberIds: [user.id], managerIds: [] }, admin.id);
  refresh();
}

/** Закрывает доступ и сразу решает, что будет с открытыми задачами в проектах. */
export async function disableUser(formData: FormData) {
  const admin = await requireAdmin();
  const id = text(formData, "userId");
  if (!id) return NOT_AVAILABLE;
  if (await isLastAdmin(id)) return LAST_ADMIN;

  // Личные задачи остаются за человеком: они нужны только ему
  const projectTasks = { assigneeId: id, projectId: { not: null } };
  const target = readHandOver(formData);
  const open = await prisma.task.findMany({ where: { ...projectTasks, status: { not: "DONE" } }, select: { projectId: true } });
  if (open.length > 0 && !target) return CHOOSE_HAND_OVER;
  const heir = target?.userId ? await prisma.user.findFirst({ where: { id: target.userId, isActive: true, NOT: { id } } }) : null;
  if (target?.userId && !heir) return NOT_AVAILABLE;

  const handedOver = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { isActive: false } });
    if (heir) {
      // Исполнителем может быть только участник проекта
      const projectIds = [...new Set(open.map((task) => task.projectId!))];
      await tx.user.update({ where: { id: heir.id }, data: { projects: { connect: toIds(projectIds) } } });
    }
    return handOver(projectTasks, target, admin.id, tx);
  });
  if (heir) await notifyTasksHandedOver(handedOver, admin);
  refresh();
}

export async function enableUser(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "userId");
  if (!id || !(await prisma.user.updateMany({ where: { id }, data: { isActive: true } })).count) return NOT_AVAILABLE;
  refresh();
}

export async function deleteUser(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "userId");
  if (!id) return NOT_AVAILABLE;
  try {
    // Перепроверяем на сервере, что истории реально нет (защита от гонки/хаков)
    const user = await prisma.user.findUnique({
      where: { id },
      include: { _count: { select: { checkIns: true, tasks: true } } }
    });

    if (!user) return NOT_AVAILABLE;
    if (user._count.checkIns > 0 || user._count.tasks > 0) return "У сотрудника есть задачи или отчёты. Отключи ему доступ.";

    await prisma.user.delete({ where: { id } });
  } catch (error) {
    console.error("Ошибка удаления пользователя:", error);
    return "Не удалось удалить: с сотрудником связаны другие записи. Отключи ему доступ.";
  }
  refresh();
}

export async function toggleAdmin(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "userId");
  const isAdmin = formData.get("isAdmin") === "true";
  if (!id) return NOT_AVAILABLE;
  if (isAdmin && await isLastAdmin(id)) return LAST_ADMIN;
  await prisma.user.update({ where: { id }, data: { isAdmin: !isAdmin } });
  refresh();
}
