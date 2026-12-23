import { createTask, getStreak, openBlocker, prisma, startOfDayInTz, updateTask, type User } from "@standup/shared";
import { MAX_QUESTION_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";

/** В большом отчёте десятки задач, стандартных пяти секунд на транзакцию может не хватить. */
const SAVE_TIMEOUT_MS = 30_000;

export type DraftAction = "DONE" | "POSTPONE" | "BLOCK" | "CREATE_DONE" | "CREATE_OPEN";

export interface DraftTask {
  refId: number;
  originalId?: string;
  action: DraftAction;
  title: string;
  projectId: string | null;
  /** Что мешает: только для BLOCK. */
  reason?: string;
}

export interface EveningAnalysis {
  summary: string;
  tasks: Omit<DraftTask, "refId">[];
  /** Новые задачи, проект которых нужно уточнить у человека. */
  unclear: { title: string; action: DraftAction }[];
}

interface OpenTask {
  id: string;
  title: string;
  projectId: string | null;
}

const asArray = (value: unknown): any[] => (Array.isArray(value) ? value : []);

function toTitle(item: any): string | null {
  const title = typeof item?.title === "string" ? item.title.trim() : "";
  return title ? truncate(title, MAX_TITLE_LENGTH) : null;
}

/** Приводит ответ модели к безопасному виду: неизвестные ID и мусор отбрасываются. */
export function normalizeAnalysis(raw: any, openTasks: OpenTask[], projects: { id: string }[]): EveningAnalysis {
  const tasks: EveningAnalysis["tasks"] = [];
  const unclear: EveningAnalysis["unclear"] = [];

  const addExisting = (id: unknown, action: DraftAction, extra: { reason?: string } = {}) => {
    const task = openTasks.find((open) => open.id === id);
    if (task && !tasks.some((draft) => draft.originalId === id)) {
      tasks.push({ originalId: task.id, action, title: task.title, projectId: task.projectId, ...extra });
    }
  };

  const addNew = (items: unknown, action: DraftAction) => {
    for (const item of asArray(items)) {
      const title = toTitle(item);
      if (!title) continue;
      const projectId = item.projectId && item.projectId !== "null" ? item.projectId : null;
      if (projectId === null || projects.some((project) => project.id === projectId)) {
        tasks.push({ action, title, projectId });
      } else {
        unclear.push({ title, action });
      }
    }
  };

  for (const id of asArray(raw?.markDoneIds)) addExisting(id, "DONE");
  for (const item of asArray(raw?.blocked)) {
    const reason = typeof item?.reason === "string" ? truncate(item.reason.trim(), MAX_QUESTION_LENGTH) : "";
    addExisting(item?.id, "BLOCK", { reason });
  }
  for (const id of asArray(raw?.postponeIds)) addExisting(id, "POSTPONE");
  addNew(raw?.createNewDone, "CREATE_DONE");
  addNew(raw?.createNewOpen, "CREATE_OPEN");

  for (const item of asArray(raw?.unclearTasks)) {
    const title = toTitle(item);
    if (title) unclear.push({ title, action: "CREATE_DONE" });
  }

  return {
    summary: typeof raw?.summary === "string" ? raw.summary.trim() : "",
    tasks,
    unclear,
  };
}

export interface SavedReport {
  completedIds: string[];
  /** Заблокированные задачи, для которых ещё не выбрали, кто поможет. */
  needHelper: { taskId: string; title: string; reason: string }[];
}

/** Сохраняет отчёт целиком или не сохраняет ничего. */
export async function saveEveningReport(userId: string, tasks: DraftTask[], summary: string): Promise<SavedReport> {
  return prisma.$transaction(async (tx) => {
    const saved: SavedReport = { completedIds: [], needHelper: [] };
    // Проекты могли удалить, пока человек заполнял отчёт
    const projectIds = tasks.flatMap((task) => (task.projectId ? [task.projectId] : []));
    const existing = new Set(
      (await tx.project.findMany({ where: { id: { in: projectIds } }, select: { id: true } })).map(({ id }) => id),
    );

    await tx.checkIn.create({
      data: {
        userId,
        type: "EVENING",
        ...(summary ? { answers: { create: { userId, value: summary } } } : {}),
      },
    });

    // Удалённую за это время задачу updateTask и openBlocker пропускают и возвращают null
    for (const task of tasks) {
      if (task.action === "DONE" && task.originalId) {
        if (await updateTask(task.originalId, { status: "DONE" }, userId, tx)) saved.completedIds.push(task.originalId);
      } else if (task.action === "BLOCK" && task.originalId) {
        const reason = task.reason || "Причина не указана";
        const blocker = await openBlocker(task.originalId, { reason, actorId: userId }, tx);
        if (blocker && !blocker.helperId) saved.needHelper.push({ taskId: task.originalId, title: task.title, reason });
      } else if (task.action === "CREATE_DONE" || task.action === "CREATE_OPEN") {
        await createTask({
          title: task.title,
          projectId: task.projectId && existing.has(task.projectId) ? task.projectId : null,
          assigneeId: userId,
          createdById: userId,
          status: task.action === "CREATE_DONE" ? "DONE" : "TODO",
        }, tx);
      }
    }
    return saved;
  }, { timeout: SAVE_TIMEOUT_MS });
}

/**
 * Пересчитывает серию дней без пропусков после сохранения отчёта.
 * Возвращает новую серию или null, если сегодня отчёт уже был.
 */
export async function updateStreak(user: User, now: Date): Promise<number | null> {
  const todayCount = await prisma.checkIn.count({
    where: { userId: user.id, type: "EVENING", createdAt: { gte: startOfDayInTz(now, user.timezone) } },
  });
  if (todayCount !== 1) return null;

  const streak = await getStreak(user, now);
  await prisma.user.update({ where: { id: user.id }, data: { streakCount: streak } });
  return streak;
}
