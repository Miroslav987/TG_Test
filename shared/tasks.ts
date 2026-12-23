import { Prisma, type Blocker, type Task, type TaskEventType, type TaskStatus } from "@prisma/client";
import { prisma } from "./client";
import { deadlineToStr } from "./dates";
import { ownTasksWhere } from "./access";

// Единственное место, где задачи создаются и меняются. Бот и сайт вызывают эти
// функции, поэтому журнал, дата завершения и блокеры всегда согласованы.

type Db = Prisma.TransactionClient;

/** Статус BLOCKED ставит только `openBlocker`: ему нужна причина. */
export type FreeStatus = Exclude<TaskStatus, "BLOCKED">;

export interface NewTask {
  title: string;
  projectId?: string | null;
  assigneeId?: string | null;
  createdById?: string | null;
  status?: FreeStatus;
  deadline?: Date | null;
}

export interface TaskChanges {
  title?: string;
  projectId?: string | null;
  assigneeId?: string | null;
  status?: FreeStatus;
  deadline?: Date | null;
}

export interface TaskUpdate {
  before: Task;
  after: Task;
}

const inTransaction = <T>(db: Db | undefined, run: (tx: Db) => Promise<T>): Promise<T> =>
  db ? run(db) : prisma.$transaction(run);

/** Блокирует строку до конца транзакции: одновременные изменения встают в очередь. */
async function lockTask(tx: Db, id: string): Promise<Task | null> {
  await tx.$queryRaw`SELECT 1 FROM "Task" WHERE "id" = ${id} FOR UPDATE`;
  return tx.task.findUnique({ where: { id } });
}

export async function createTask(input: NewTask, db?: Db): Promise<Task> {
  const { title, projectId = null, assigneeId = null, createdById = null, status = "TODO", deadline = null } = input;
  const now = new Date();
  return (db ?? prisma).task.create({
    data: {
      title, projectId, assigneeId, createdById, status, deadline,
      deadlineSetAt: deadline ? now : null,
      completedAt: status === "DONE" ? now : null,
      events: { create: { type: "CREATED", actorId: createdById, newValue: title } },
    },
  });
}

/** Меняет задачу и записывает в журнал то, что действительно изменилось. Возвращает null, если задачи нет. */
export function updateTask(id: string, changes: TaskChanges, actorId: string | null, db?: Db): Promise<TaskUpdate | null> {
  return inTransaction(db, async (tx) => {
    const before = await lockTask(tx, id);
    if (!before) return null;

    const now = new Date();
    const data: Prisma.TaskUncheckedUpdateInput = {};
    const events: { type: TaskEventType; oldValue: string | null; newValue: string | null }[] = [];

    if (changes.title !== undefined && changes.title !== before.title) {
      data.title = changes.title;
      events.push({ type: "TITLE", oldValue: before.title, newValue: changes.title });
    }
    if (changes.status !== undefined && changes.status !== before.status) {
      data.status = changes.status;
      data.completedAt = changes.status === "DONE" ? now : null;
      events.push({ type: "STATUS", oldValue: before.status, newValue: changes.status });
      await tx.blocker.updateMany({
        where: { taskId: id, resolvedAt: null },
        data: { resolvedAt: now, resolvedById: actorId },
      });
    }
    if (changes.projectId !== undefined && changes.projectId !== before.projectId) {
      const name = async (projectId: string | null) =>
        projectId && ((await tx.project.findUnique({ where: { id: projectId } }))?.name ?? null);
      data.projectId = changes.projectId;
      events.push({ type: "PROJECT", oldValue: await name(before.projectId), newValue: await name(changes.projectId) });
    }
    if (changes.assigneeId !== undefined && changes.assigneeId !== before.assigneeId) {
      const name = async (userId: string | null) =>
        userId && ((await tx.user.findUnique({ where: { id: userId } }))?.name ?? null);
      data.assigneeId = changes.assigneeId;
      data.acknowledgedAt = null;
      events.push({ type: "ASSIGNEE", oldValue: await name(before.assigneeId), newValue: await name(changes.assigneeId) });
    }
    if (changes.deadline !== undefined && changes.deadline?.getTime() !== before.deadline?.getTime()) {
      data.deadline = changes.deadline;
      data.deadlineSetAt = changes.deadline ? now : null;
      events.push({
        type: "DEADLINE",
        oldValue: before.deadline && deadlineToStr(before.deadline),
        newValue: changes.deadline && deadlineToStr(changes.deadline),
      });
    }
    if (events.length === 0) return { before, after: before };

    // Новый срок или новый исполнитель: прежние напоминания больше не считаются
    if ("deadline" in data || "assigneeId" in data) {
      data.deadlineSoonNotifiedAt = null;
      data.deadlineDayNotifiedAt = null;
    }
    const after = await tx.task.update({
      where: { id },
      data: { ...data, events: { create: events.map((event) => ({ ...event, actorId })) } },
    });
    return { before, after };
  });
}

/** Передаёт открытые задачи другому человеку, а с `null` оставляет их без исполнителя. Возвращает id изменённых. */
export async function reassignOpenTasks(where: Prisma.TaskWhereInput, assigneeId: string | null, actorId: string, db: Db): Promise<string[]> {
  const tasks = await db.task.findMany({ where: { AND: [where, { status: { not: "DONE" } }] }, select: { id: true } });
  for (const { id } of tasks) await updateTask(id, { assigneeId }, actorId, db);
  return tasks.map(({ id }) => id);
}

/** Отмечает задачу заблокированной. Если блокер уже открыт, обновляет его. Возвращает null, если задачи нет. */
export function openBlocker(
  taskId: string,
  { reason, helperId = null, actorId }: { reason: string; helperId?: string | null; actorId: string },
  db?: Db,
): Promise<Blocker | null> {
  return inTransaction(db, async (tx) => {
    const task = await lockTask(tx, taskId);
    if (!task) return null;

    if (task.status !== "BLOCKED") {
      await tx.task.update({
        where: { id: taskId },
        data: {
          status: "BLOCKED",
          completedAt: null,
          events: { create: { type: "STATUS", actorId, oldValue: task.status, newValue: "BLOCKED" } },
        },
      });
    }
    const current = await tx.blocker.findFirst({ where: { taskId, resolvedAt: null } });
    if (!current) return tx.blocker.create({ data: { taskId, reason, helperId, reportedById: actorId } });
    return tx.blocker.update({
      where: { id: current.id },
      data: { reason, reportedById: actorId, ...(helperId ? { helperId, lastReminderAt: null } : {}) },
    });
  });
}

/** Снимает блокер и возвращает задачу в работу. Возвращает false, если он уже снят. */
export function resolveBlocker(blockerId: string, actorId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const blocker = await tx.blocker.findUnique({ where: { id: blockerId } });
    if (!blocker || !(await lockTask(tx, blocker.taskId))) return false;
    // Повторная проверка уже под блокировкой: кнопку могли нажать двое одновременно
    if (!(await tx.blocker.count({ where: { id: blockerId, resolvedAt: null } }))) return false;
    await updateTask(blocker.taskId, { status: "IN_PROGRESS" }, actorId, tx);
    return true;
  });
}

/** Открытые задачи человека для утреннего плана: сначала срочные и уже начатые. */
export async function openTasksForPlan(userId: string) {
  const tasks = await prisma.task.findMany({
    where: { status: { not: "DONE" }, ...ownTasksWhere(userId) },
    include: { project: { select: { name: true } } },
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
  });
  const rank = (task: Task) => (task.deadline || task.status === "IN_PROGRESS" ? 0 : 1);
  return tasks.sort((a, b) => rank(a) - rank(b));
}

/** Задачи из утренних планов человека, начиная с указанного момента. */
export async function getPlannedTasks(userId: string, since: Date) {
  return prisma.task.findMany({
    where: { plannedIn: { some: { userId, type: "MORNING", createdAt: { gte: since } } } },
    include: { project: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
}
