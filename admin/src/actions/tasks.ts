"use server";
import {
  canDeleteTask, canManageTask, canViewTask, createTask as createTaskRecord, isManager, managesProject, notifyBlockerOpened, notifyBlockerResolved,
  notifyDeadlineChanged, notifyTaskAssigned, notifyTaskComment, notifyTasksCompleted, openBlocker, prisma, readableProjectsWhere,
  resolveBlocker, updateTask as updateTaskRecord, type FreeStatus, type TaskChanges,
} from "@standup/shared";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, type CurrentUser } from "../lib/auth";
import { deadline, list, NO_TITLE, NOT_AVAILABLE, text } from "../lib/form";

const MAX_TITLE_LENGTH = 300;
const NOT_A_MEMBER = "Исполнитель не участвует в этом проекте. Сначала добавь его в команду.";
const NO_PROJECT = "Ты не участвуешь в этом проекте или он в архиве.";
const FREE_STATUSES: readonly string[] = ["TODO", "IN_PROGRESS", "DONE"] satisfies FreeStatus[];

/** Задачи видны на многих страницах, поэтому обновляем их все. */
const refresh = () => revalidatePath("/", "layout");

const areMembers = async (userIds: string[], projectId: string) =>
  (await prisma.user.count({ where: { id: { in: userIds }, isActive: true, projects: { some: { id: projectId } } } })) === userIds.length;

/** Действующий проект, в который человек может положить задачу. */
const canUseProject = async (user: CurrentUser, projectId: string) =>
  (await prisma.project.count({ where: { AND: [{ id: projectId, isActive: true }, readableProjectsWhere(user)] } })) > 0;

/** Задача, если человек может ею управлять. */
async function findManagedTask(user: CurrentUser, taskId: string | null) {
  const task = taskId ? await prisma.task.findUnique({ where: { id: taskId } }) : null;
  return task && canManageTask(user, task) ? task : null;
}

/**
 * Новая задача. Руководитель поручает её одному или сразу нескольким участникам проекта:
 * каждый получает свою. Остальные создают задачи только себе.
 */
export async function createTask(formData: FormData) {
  const user = await requireUser();
  const title = text(formData, "title", MAX_TITLE_LENGTH);
  const projectId = text(formData, "projectId");
  if (!title) return NO_TITLE;
  if (projectId && !(await canUseProject(user, projectId))) return NO_PROJECT;

  const canAssign = projectId !== null && managesProject(user, projectId);
  const assigneeIds = canAssign ? list(formData, "assigneeIds") : [];
  if (projectId && !(await areMembers(assigneeIds, projectId))) return NOT_A_MEMBER;
  // Задача проекта может подождать исполнителя, а своя сразу назначается автору
  const assignees = assigneeIds.length > 0 ? assigneeIds : [canAssign ? null : user.id];

  const tasks = await prisma.$transaction(async (tx) => {
    const created = [];
    for (const assigneeId of assignees) {
      created.push(await createTaskRecord({ title, projectId, assigneeId, createdById: user.id, deadline: deadline(formData) }, tx));
    }
    return created;
  });
  await Promise.all(tasks.filter(({ assigneeId }) => assigneeId).map(({ id }) => notifyTaskAssigned(id, user)));
  refresh();
}

/** Правка задачи. Исполнителя меняет только руководитель проекта, остальное — любой, кто управляет задачей. */
export async function updateTask(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const title = text(formData, "title", MAX_TITLE_LENGTH);
  if (!title) return NO_TITLE;
  if (!task) return NOT_AVAILABLE;

  const changes: TaskChanges = { title, deadline: deadline(formData) };
  const projectId = formData.has("projectId") ? text(formData, "projectId") : task.projectId;
  const isMoved = projectId !== task.projectId;
  if (isMoved && projectId && !(await canUseProject(user, projectId))) return NO_PROJECT;
  changes.projectId = projectId;

  if (formData.has("assigneeId") && managesProject(user, projectId)) changes.assigneeId = text(formData, "assigneeId");
  const assigneeId = changes.assigneeId === undefined ? task.assigneeId : changes.assigneeId;
  const isNewAssignee = assigneeId !== task.assigneeId;
  // Прежнего исполнителя, которого убрали из команды, правка названия или срока не трогает
  if (projectId && assigneeId && (isMoved || isNewAssignee) && !(await areMembers([assigneeId], projectId))) return NOT_A_MEMBER;
  if (isMoved && !projectId && assigneeId && assigneeId !== user.id) return "Без проекта может быть только своя задача.";

  const update = await updateTaskRecord(task.id, changes, user.id);
  if (isNewAssignee) await notifyTaskAssigned(task.id, user);
  else if (update && update.before.deadline?.getTime() !== update.after.deadline?.getTime()) await notifyDeadlineChanged(task.id, user);
  refresh();
}

export async function updateTaskStatus(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const status = text(formData, "status");
  if (!task || !status || !FREE_STATUSES.includes(status)) return NOT_AVAILABLE;
  const update = await updateTaskRecord(task.id, { status: status as FreeStatus }, user.id);
  if (status === "DONE" && update?.before.status !== "DONE") await notifyTasksCompleted([task.id], user);
  refresh();
}

export async function blockTask(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const reason = text(formData, "reason");
  const helperId = text(formData, "helperId");
  if (!reason) return "Напиши, что мешает.";
  if (!task || helperId === user.id) return NOT_AVAILABLE;
  if (helperId && !(await prisma.user.count({ where: { id: helperId, isActive: true } }))) return NOT_AVAILABLE;
  const blocker = await openBlocker(task.id, { reason, helperId, actorId: user.id });
  if (blocker && helperId) await notifyBlockerOpened(blocker.id);
  refresh();
}

export async function resolveTaskBlocker(formData: FormData) {
  const user = await requireUser();
  const blockerId = text(formData, "blockerId");
  const blocker = blockerId ? await prisma.blocker.findUnique({ where: { id: blockerId }, include: { task: true } }) : null;
  if (!blocker || !(canManageTask(user, blocker.task) || blocker.helperId === user.id)) return NOT_AVAILABLE;
  if (await resolveBlocker(blocker.id, user.id)) await notifyBlockerResolved(blocker.id, user);
  refresh();
}

export async function addTaskComment(formData: FormData) {
  const user = await requireUser();
  const taskId = text(formData, "taskId");
  const comment = text(formData, "text");
  const task = taskId ? await prisma.task.findUnique({ where: { id: taskId } }) : null;
  if (!comment) return "Напиши комментарий.";
  if (!task || !canViewTask(user, task)) return NOT_AVAILABLE;
  const { id } = await prisma.taskComment.create({ data: { taskId: task.id, authorId: user.id, text: comment } });
  await notifyTaskComment(id);
  refresh();
}

/** Удалить можно задачу своего проекта или личную, которую человек сам себе и поставил. */
export async function deleteTask(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  if (!task || !canDeleteTask(user, task)) return NOT_AVAILABLE;
  await prisma.task.deleteMany({ where: { id: task.id } });
  refresh();
  // Со страницы самой задачи нужно уйти: её больше нет
  if (formData.get("leave") === "true") redirect(task.projectId && isManager(user) ? "/projects" : "/my-tasks");
}
