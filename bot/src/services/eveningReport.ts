import { subDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { prisma, shiftDateStr, startOfDayInTz, toDateStr, fromDateStr, type User } from "@standup/shared";
import { MAX_TITLE_LENGTH, truncate } from "../utils/text";

export type DraftAction = "DONE" | "POSTPONE" | "CREATE_DONE" | "CREATE_OPEN";

export interface DraftTask {
  refId: number;
  originalId?: string;
  action: DraftAction;
  title: string;
  projectId: string | null;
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

  const addExisting = (ids: unknown, action: DraftAction) => {
    for (const id of asArray(ids)) {
      const task = openTasks.find((open) => open.id === id);
      if (task && !tasks.some((draft) => draft.originalId === id)) {
        tasks.push({ originalId: task.id, action, title: task.title, projectId: task.projectId });
      }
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

  addExisting(raw?.markDoneIds, "DONE");
  addExisting(raw?.postponeIds, "POSTPONE");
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

/** Сохраняет отчёт целиком или не сохраняет ничего. */
export async function saveEveningReport(userId: string, tasks: DraftTask[], summary: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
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

    for (const task of tasks) {
      if (task.action === "DONE" && task.originalId) {
        // updateMany не падает, если задачу за это время удалили
        await tx.task.updateMany({ where: { id: task.originalId }, data: { status: "DONE" } });
      } else if (task.action === "CREATE_DONE" || task.action === "CREATE_OPEN") {
        await tx.task.create({
          data: {
            title: task.title,
            projectId: task.projectId && existing.has(task.projectId) ? task.projectId : null,
            assigneeId: userId,
            createdById: userId,
            status: task.action === "CREATE_DONE" ? "DONE" : "TODO",
          },
        });
      }
    }
  });
}

/**
 * Пересчитывает серию дней без пропусков после сохранения отчёта.
 * Возвращает новую серию или null, если сегодня отчёт уже был.
 */
export async function updateStreak(user: User, now: Date): Promise<number | null> {
  const { id: userId, timezone, workDays } = user;
  const todayCount = await prisma.checkIn.count({
    where: { userId, type: "EVENING", createdAt: { gte: startOfDayInTz(now, timezone) } },
  });
  if (todayCount !== 1) return null;

  let streak = 1;
  for (let daysAgo = 1; daysAgo <= 14; daysAgo++) {
    const date = subDays(now, daysAgo);
    if (!workDays.includes(Number(formatInTimeZone(date, timezone, "i")))) continue;

    const dateStr = toDateStr(date, timezone);
    const previous = await prisma.checkIn.findFirst({
      where: {
        userId,
        type: "EVENING",
        createdAt: { gte: fromDateStr(dateStr, timezone), lt: fromDateStr(shiftDateStr(dateStr, 1), timezone) },
      },
    });
    if (previous) {
      const { streakCount } = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      streak = streakCount + 1;
    }
    break;
  }

  await prisma.user.update({ where: { id: userId }, data: { streakCount: streak } });
  return streak;
}
