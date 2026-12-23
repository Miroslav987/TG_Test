"use server";
import {
  canManageTask, canViewTask, createTask as createTaskRecord, managesProject, notifyBlockerOpened, notifyBlockerResolved,
  notifyDeadlineChanged, notifyTaskAssigned, notifyTaskComment, notifyTasksCompleted, openBlocker, prisma, resolveBlocker,
  updateTask as updateTaskRecord, type FreeStatus,
} from "@standup/shared";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager, requireUser, type CurrentUser } from "../lib/auth";
import { deadline, text } from "../lib/form";

const MAX_TITLE_LENGTH = 300;
const FREE_STATUSES: readonly string[] = ["TODO", "IN_PROGRESS", "DONE"] satisfies FreeStatus[];

/** Задачи видны на многих страницах, поэтому обновляем их все. */
const refresh = () => revalidatePath("/", "layout");

const isMember = async (userId: string, projectId: string) =>
  (await prisma.user.count({ where: { id: userId, isActive: true, projects: { some: { id: projectId } } } })) > 0;

/** Задача, если человек может ею управлять. */
async function findManagedTask(user: CurrentUser, taskId: string | null) {
  const task = taskId ? await prisma.task.findUnique({ where: { id: taskId } }) : null;
  return task && canManageTask(user, task) ? task : null;
}

export async function createTask(formData: FormData) {
  const user = await requireManager();
  const projectId = text(formData, "projectId");
  const title = text(formData, "title", MAX_TITLE_LENGTH);
  const assigneeId = text(formData, "assigneeId");
  if (!projectId || !title || !managesProject(user, projectId)) return;
  if (assigneeId && !(await isMember(assigneeId, projectId))) return;

  const task = await createTaskRecord({ title, projectId, assigneeId, createdById: user.id, deadline: deadline(formData) });
  if (assigneeId) await notifyTaskAssigned(task.id, user);
  refresh();
}

/** Своя задача: её создаёт для себя любой сотрудник, в своём проекте или без него. */
export async function createOwnTask(formData: FormData) {
  const user = await requireUser();
  const title = text(formData, "title", MAX_TITLE_LENGTH);
  const projectId = text(formData, "projectId");
  if (!title) return;
  const isOwnProject = !projectId ||
    (await prisma.project.count({ where: { id: projectId, isActive: true, users: { some: { id: user.id } } } })) > 0;
  if (!isOwnProject) return;
  await createTaskRecord({ title, projectId, assigneeId: user.id, createdById: user.id, deadline: deadline(formData) });
  refresh();
}

/** Правка из карточки проекта: доступна только тому, кто руководит проектом. */
export async function updateTask(formData: FormData) {
  const user = await requireManager();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const title = text(formData, "title", MAX_TITLE_LENGTH);
  const assigneeId = text(formData, "assigneeId");
  if (!task || !title || !managesProject(user, task.projectId)) return;
  const isNewAssignee = assigneeId !== null && assigneeId !== task.assigneeId;
  if (isNewAssignee && task.projectId && !(await isMember(assigneeId, task.projectId))) return;

  const update = await updateTaskRecord(task.id, { title, assigneeId, deadline: deadline(formData) }, user.id);
  if (isNewAssignee) await notifyTaskAssigned(task.id, user);
  else if (update && update.before.deadline?.getTime() !== update.after.deadline?.getTime()) await notifyDeadlineChanged(task.id, user);
  refresh();
}

export async function updateTaskStatus(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const status = text(formData, "status");
  if (!task || !status || !FREE_STATUSES.includes(status)) return;
  const update = await updateTaskRecord(task.id, { status: status as FreeStatus }, user.id);
  if (status === "DONE" && update?.before.status !== "DONE") await notifyTasksCompleted([task.id], user);
  refresh();
}

export async function blockTask(formData: FormData) {
  const user = await requireUser();
  const task = await findManagedTask(user, text(formData, "taskId"));
  const reason = text(formData, "reason");
  const helperId = text(formData, "helperId");
  if (!task || !reason || helperId === user.id) return;
  if (helperId && !(await prisma.user.count({ where: { id: helperId, isActive: true } }))) return;
  const blocker = await openBlocker(task.id, { reason, helperId, actorId: user.id });
  if (blocker && helperId) await notifyBlockerOpened(blocker.id);
  refresh();
}

export async function resolveTaskBlocker(formData: FormData) {
  const user = await requireUser();
  const blockerId = text(formData, "blockerId");
  const blocker = blockerId ? await prisma.blocker.findUnique({ where: { id: blockerId }, include: { task: true } }) : null;
  if (!blocker || !(canManageTask(user, blocker.task) || blocker.helperId === user.id)) return;
  if (await resolveBlocker(blocker.id, user.id)) await notifyBlockerResolved(blocker.id, user);
  refresh();
}

export async function addTaskComment(formData: FormData) {
  const user = await requireUser();
  const taskId = text(formData, "taskId");
  const comment = text(formData, "text");
  const task = taskId ? await prisma.task.findUnique({ where: { id: taskId } }) : null;
  if (!task || !comment || !canViewTask(user, task)) return;
  const { id } = await prisma.taskComment.create({ data: { taskId: task.id, authorId: user.id, text: comment } });
  await notifyTaskComment(id);
  refresh();
}

export async function deleteTask(formData: FormData) {
  const user = await requireManager();
  const task = await findManagedTask(user, text(formData, "taskId"));
  if (!task) return;
  await prisma.task.deleteMany({ where: { id: task.id } });
  refresh();
  // Со страницы самой задачи нужно уйти: её больше нет
  if (formData.get("leave") === "true") redirect(task.projectId ? "/projects" : "/my-tasks");
}
