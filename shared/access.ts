import type { Prisma, Task } from "@prisma/client";

/** Тот, чьи права проверяются. Архивные проекты в `managedProjects` не попадают. */
export interface Actor {
  id: string;
  isAdmin: boolean;
  managedProjects: { id: string; name: string }[];
}

/** Подключать к запросу пользователя, чтобы получить `Actor`. */
export const actorInclude = {
  managedProjects: { where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } },
} satisfies Prisma.UserInclude;

/** Админ или руководитель хотя бы одного проекта. */
export const isManager = (actor: Actor) => actor.isAdmin || actor.managedProjects.length > 0;

export const managedProjectIds = (actor: Actor) => actor.managedProjects.map(({ id }) => id);

export const managesProject = (actor: Actor, projectId: string | null) =>
  actor.isAdmin || actor.managedProjects.some(({ id }) => id === projectId);

type TaskOwnership = Pick<Task, "assigneeId" | "createdById" | "projectId">;

/** Своя задача: назначена человеку либо личная без исполнителя. */
export const ownsTask = (userId: string, task: TaskOwnership) =>
  task.assigneeId === userId || (task.assigneeId === null && task.createdById === userId);

export const ownTasksWhere = (userId: string): Prisma.TaskWhereInput =>
  ({ OR: [{ assigneeId: userId }, { assigneeId: null, createdById: userId }] });

export const canManageTask = (actor: Actor, task: TaskOwnership) =>
  ownsTask(actor.id, task) || managesProject(actor, task.projectId);

/** Автор видит, что стало с поручением, даже если управлять им уже не может. */
export const canViewTask = (actor: Actor, task: TaskOwnership) =>
  canManageTask(actor, task) || task.createdById === actor.id;

/** Сотрудники и проекты, которые видит руководитель. Админ видит всё. */
export const visibleUsersWhere = (actor: Actor): Prisma.UserWhereInput =>
  actor.isAdmin ? {} : { projects: { some: { id: { in: managedProjectIds(actor) } } } };

export const visibleProjectsWhere = (actor: Actor): Prisma.ProjectWhereInput =>
  actor.isAdmin ? {} : { id: { in: managedProjectIds(actor) } };

export const visibleTasksWhere = (actor: Actor): Prisma.TaskWhereInput =>
  actor.isAdmin ? {} : { projectId: { in: managedProjectIds(actor) } };
