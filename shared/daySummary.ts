import type { Prisma } from "@prisma/client";
import { visibleTasksWhere, visibleUsersWhere, type Actor } from "./access";
import { prisma } from "./client";
import { isOverdue, safeTimezone, startOfDayInTz, toDateStr, DEFAULT_TIMEZONE } from "./dates";
import { findCurrentAbsence, findPartialAbsencesOn, isWorkDay } from "./schedule";

/**
 * SUBMITTED — сдал вечерний отчёт, MISSING — должен был, но не сдал,
 * остальные сегодня сдавать не обязаны.
 */
export type DayState = "SUBMITTED" | "MISSING" | "ABSENT" | "PAUSED" | "DAY_OFF";

/** С запасом на пояса и перевод часов: точные границы дня проверяются для каждого сотрудника отдельно. */
const LONGEST_DAY_MS = 26 * 60 * 60 * 1000;

const checkInInclude = {
  answers: { orderBy: { createdAt: "asc" } },
  plannedTasks: { include: { project: true } },
} satisfies Prisma.CheckInInclude;

/**
 * Картина дня для руководителя. Дашборд и сводка в Telegram строятся по этим же
 * данным, поэтому всегда совпадают. «Сегодня» у каждого сотрудника своё, по его поясу.
 */
export async function getDaySummary(actor: Actor, now: Date) {
  const since = new Date(now.getTime() - LONGEST_DAY_MS);
  const tasksWhere = visibleTasksWhere(actor);

  const users = await prisma.user.findMany({
    where: { isActive: true, ...visibleUsersWhere(actor) },
    include: { absences: { where: { status: "ACTIVE" } } },
    orderBy: { name: "asc" },
  });
  const userIds = users.map(({ id }) => id);

  const [checkIns, movedTasks, blockers, withDeadline] = await Promise.all([
    prisma.checkIn.findMany({
      where: { userId: { in: userIds }, createdAt: { gte: since, lte: now } },
      include: checkInInclude,
      orderBy: { createdAt: "asc" },
    }),
    prisma.task.findMany({
      where: {
        AND: [tasksWhere, { OR: [{ completedAt: { gte: since } }, { events: { some: { createdAt: { gte: since } } } }] }],
      },
      include: { project: true, events: { where: { createdAt: { gte: since } }, select: { createdAt: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.blocker.findMany({
      where: { resolvedAt: null, task: tasksWhere },
      include: { helper: true, task: { include: { assignee: true, project: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.task.findMany({
      where: { AND: [tasksWhere, { status: { not: "DONE" }, deadline: { lt: now } }] },
      include: { assignee: true, project: true },
      orderBy: { deadline: "asc" },
    }),
  ]);

  const people = users.map((user) => {
    const timezone = safeTimezone(user.timezone);
    const dayStart = startOfDayInTz(now, timezone);
    const isToday = (date: Date | null) => date !== null && date >= dayStart;

    const today = checkIns.filter((checkIn) => checkIn.userId === user.id && isToday(checkIn.createdAt));
    const reports = today.filter((checkIn) => checkIn.type === "EVENING");
    const plan = new Map(today.filter((checkIn) => checkIn.type === "MORNING")
      .flatMap((checkIn) => checkIn.plannedTasks)
      .filter((task) => actor.isAdmin || actor.managedProjects.some(({ id }) => id === task.projectId))
      .map((task) => [task.id, task]));

    const absence = findCurrentAbsence(user.absences, timezone, now);
    let state: DayState = "MISSING";
    if (reports.length > 0) state = "SUBMITTED";
    else if (absence) state = "ABSENT";
    else if (user.pausedUntil && user.pausedUntil > now) state = "PAUSED";
    else if (!isWorkDay({ ...user, timezone }, now)) state = "DAY_OFF";

    return {
      user: { ...user, timezone },
      state,
      absence,
      partialAbsences: findPartialAbsencesOn(user.absences, timezone, toDateStr(now, timezone)),
      reports,
      planAnswers: today.filter((checkIn) => checkIn.type === "MORNING").flatMap((checkIn) => checkIn.answers),
      plannedTasks: [...plan.values()],
      movedTasks: movedTasks.filter((task) =>
        (task.assigneeId === user.id || (task.assigneeId === null && task.createdById === user.id)) &&
        (isToday(task.completedAt) || task.events.some((event) => isToday(event.createdAt)))),
    };
  });

  return {
    people,
    blockers,
    overdue: withDeadline.filter((task) =>
      isOverdue(task, toDateStr(now, safeTimezone(task.assignee?.timezone ?? DEFAULT_TIMEZONE)))),
  };
}

export type DaySummary = Awaited<ReturnType<typeof getDaySummary>>;
