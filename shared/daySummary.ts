import type { Prisma } from "@prisma/client";
import { visibleTasksWhere, visibleUsersWhere, type Actor } from "./access";
import { prisma } from "./client";
import { DEFAULT_TIMEZONE, fromDateStr, isoDayOf, isOverdue, safeTimezone, shiftDateStr, toDateStr } from "./dates";
import { findAbsenceOn, findPartialAbsencesOn } from "./schedule";
import { isPausedOn } from "./streak";

/**
 * SUBMITTED — сдал вечерний отчёт, MISSING — должен был, но не сдал,
 * остальные сегодня сдавать не обязаны.
 */
export type DayState = "SUBMITTED" | "MISSING" | "ABSENT" | "PAUSED" | "DAY_OFF";

const HOUR = 60 * 60 * 1000;

/**
 * Промежуток, в который день помещается целиком в любом поясе, от UTC+14 до UTC−12.
 * Точные границы проверяются для каждого сотрудника отдельно.
 */
function widestDay(now: Date, date?: string): { gte: Date; lte: Date } {
  if (!date) return { gte: new Date(now.getTime() - 26 * HOUR), lte: now };
  const midnight = Date.parse(`${date}T00:00:00Z`);
  return { gte: new Date(midnight - 14 * HOUR), lte: new Date(Math.min(midnight + 36 * HOUR, now.getTime())) };
}

const checkInInclude = {
  answers: { orderBy: { createdAt: "asc" } },
  plannedTasks: { include: { project: true } },
} satisfies Prisma.CheckInInclude;

/**
 * Картина дня для руководителя. Дашборд и сводка в Telegram строятся по этим же
 * данным, поэтому всегда совпадают. «Сегодня» у каждого сотрудника своё, по его поясу.
 *
 * `date` открывает прошедший день: отчёты и задачи берутся за него, а препятствия,
 * просрочка и статусы задач остаются нынешними, прежних система не хранит.
 */
export async function getDaySummary(actor: Actor, now: Date, date?: string) {
  const period = widestDay(now, date);
  const tasksWhere = visibleTasksWhere(actor);

  const users = await prisma.user.findMany({
    where: { isActive: true, ...visibleUsersWhere(actor) },
    include: { absences: { where: { status: "ACTIVE" } }, pauses: { where: { endsAt: { gte: period.gte } } } },
    orderBy: { name: "asc" },
  });
  const userIds = users.map(({ id }) => id);

  const [checkIns, movedTasks, blockers, withDeadline] = await Promise.all([
    prisma.checkIn.findMany({
      where: { userId: { in: userIds }, createdAt: period },
      include: checkInInclude,
      orderBy: { createdAt: "asc" },
    }),
    prisma.task.findMany({
      where: {
        AND: [tasksWhere, { OR: [{ completedAt: period }, { events: { some: { createdAt: period } } }] }],
      },
      include: { project: true, events: { where: { createdAt: period }, select: { createdAt: true } } },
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
    const day = date ?? toDateStr(now, timezone);
    const [dayStart, dayEnd] = [fromDateStr(day, timezone), fromDateStr(shiftDateStr(day, 1), timezone)];
    const isThatDay = (moment: Date | null) => moment !== null && moment >= dayStart && moment < dayEnd;

    const dayCheckIns = checkIns.filter((checkIn) => checkIn.userId === user.id && isThatDay(checkIn.createdAt));
    const reports = dayCheckIns.filter((checkIn) => checkIn.type === "EVENING");
    const plan = new Map(dayCheckIns.filter((checkIn) => checkIn.type === "MORNING")
      .flatMap((checkIn) => checkIn.plannedTasks)
      .filter((task) => actor.isAdmin || actor.managedProjects.some(({ id }) => id === task.projectId))
      .map((task) => [task.id, task]));

    const absence = findAbsenceOn(user.absences, timezone, day);
    let state: DayState = "MISSING";
    if (reports.length > 0) state = "SUBMITTED";
    else if (absence) state = "ABSENT";
    else if (date ? isPausedOn(user.pauses, timezone, day) : user.pausedUntil && user.pausedUntil > now) state = "PAUSED";
    else if (!user.workDays.includes(isoDayOf(day))) state = "DAY_OFF";

    return {
      user: { ...user, timezone },
      state,
      absence,
      partialAbsences: findPartialAbsencesOn(user.absences, timezone, day),
      reports,
      planAnswers: dayCheckIns.filter((checkIn) => checkIn.type === "MORNING").flatMap((checkIn) => checkIn.answers),
      plannedTasks: [...plan.values()],
      movedTasks: movedTasks.filter((task) =>
        (task.assigneeId === user.id || (task.assigneeId === null && task.createdById === user.id)) &&
        (isThatDay(task.completedAt) || task.events.some((event) => isThatDay(event.createdAt)))),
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
