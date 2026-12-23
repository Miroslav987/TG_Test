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

/** Удалить задачу вместе с историей может руководитель проекта, а сотрудник — только ту, что поставил себе сам. */
export const canDeleteTask = (actor: Actor, task: TaskOwnership) =>
  managesProject(actor, task.projectId) || (ownsTask(actor.id, task) && task.createdById === actor.id);

/** Автор видит, что стало с поручением, даже если управлять им уже не может. */
export const canViewTask = (actor: Actor, task: TaskOwnership) =>
  canManageTask(actor, task) || task.createdById === actor.id;

/** Сотрудники и проекты, которые видит руководитель. Админ видит всё. */
export const visibleUsersWhere = (actor: Actor): Prisma.UserWhereInput =>
  actor.isAdmin ? {} : { projects: { some: { id: { in: managedProjectIds(actor) } } } };

// Для админа условия ниже пустые, а Prisma отбрасывает пустое условие внутри OR.
// Поэтому «доступное руководителю или своё» собирается здесь, а не там, где нужно.

/** Чьи отчёты можно читать: свои и сотрудников, которых видит руководитель. */
export const readableUsersWhere = (actor: Actor): Prisma.UserWhereInput =>
  actor.isAdmin ? {} : { OR: [{ id: actor.id }, visibleUsersWhere(actor)] };

/** Проекты, которыми человек руководит или в которых участвует. */
export const readableProjectsWhere = (actor: Actor): Prisma.ProjectWhereInput =>
  actor.isAdmin ? {} : { OR: [visibleProjectsWhere(actor), { users: { some: { id: actor.id } } }] };

/** Свои задачи и задачи проектов, которыми человек руководит. */
export const readableTasksWhere = (actor: Actor): Prisma.TaskWhereInput =>
  actor.isAdmin ? {} : { OR: [visibleTasksWhere(actor), ownTasksWhere(actor.id)] };

/** Чьи отсутствия видны в календаре: свои и коллег по общим проектам. Причины показываем отдельно. */
export const calendarUsersWhere = (actor: Actor): Prisma.UserWhereInput =>
  actor.isAdmin ? {} : {
    OR: [
      readableUsersWhere(actor),
      { projects: { some: { isActive: true, users: { some: { id: actor.id } } } } },
    ],
  };

export const visibleProjectsWhere = (actor: Actor): Prisma.ProjectWhereInput =>
  actor.isAdmin ? {} : { id: { in: managedProjectIds(actor) } };

export const visibleTasksWhere = (actor: Actor): Prisma.TaskWhereInput =>
  actor.isAdmin ? {} : { projectId: { in: managedProjectIds(actor) } };
