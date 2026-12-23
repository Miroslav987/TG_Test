import type { Absence, Pause, User } from "@prisma/client";
import { visibleTasksWhere, visibleUsersWhere, type Actor } from "./access";
import { prisma } from "./client";
import { deadlineToStr, fromDateStr, isOverdue, isoDayOf, safeTimezone, shiftDateStr, toDateStr } from "./dates";
import { findAbsenceOn } from "./schedule";
import { getSettings } from "./settings";
import { isPausedOn } from "./streak";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Сколько отчётов человек должен был сдать и сколько сдал. Выходные, отсутствия, паузы
 * и дни до первого отчёта не считаются. Сегодняшний день учитывается, только если отчёт уже есть.
 */
export function countReportDays(
  user: Pick<User, "timezone" | "workDays">,
  reportedDates: Set<string>,
  absences: Pick<Absence, "type" | "startDate" | "endDate">[],
  pauses: Pick<Pause, "startedAt" | "endsAt">[],
  { from, today, firstReport }: { from: string; today: string; firstReport: string | null },
): { expected: number; submitted: number } {
  const { timezone, workDays } = user;
  let expected = 0;
  let submitted = 0;
  if (!firstReport) return { expected, submitted };
  for (let date = from > firstReport ? from : firstReport; date <= today; date = shiftDateStr(date, 1)) {
    if (reportedDates.has(date)) {
      submitted++;
      expected++;
    } else if (date < today && workDays.includes(isoDayOf(date)) &&
      !findAbsenceOn(absences, timezone, date) && !isPausedOn(pauses, timezone, date)) expected++;
  }
  return { expected, submitted };
}

export interface Workload {
  id: string | null;
  name: string;
  todo: number;
  inProgress: number;
  blocked: number;
  overdue: number;
}

/** Показатели за последние `days` дней по людям и задачам, которые видит руководитель. */
export async function getAnalytics(actor: Actor, days: number, now: Date) {
  const { timezone } = await getSettings();
  const from = shiftDateStr(toDateStr(now, timezone), 1 - days);
  const since = fromDateStr(from, timezone);
  // Запас на разницу поясов: точные границы дня проверяются для каждого сотрудника
  const wideSince = new Date(since.getTime() - DAY_MS);
  const tasksWhere = visibleTasksWhere(actor);

  const users = await prisma.user.findMany({
    where: { isActive: true, ...visibleUsersWhere(actor) },
    include: {
      absences: { where: { status: "ACTIVE", endDate: { gte: wideSince } } },
      pauses: { where: { endsAt: { gte: wideSince } } },
    },
    orderBy: { name: "asc" },
  });
  const userIds = users.map(({ id }) => id);

  const [checkIns, firstReports, openTasks, doneWithDeadline, resolvedBlockers, openBlockers] = await Promise.all([
    prisma.checkIn.findMany({
      where: { type: "EVENING", userId: { in: userIds }, createdAt: { gte: wideSince, lte: now } },
      select: { userId: true, createdAt: true },
    }),
    prisma.checkIn.groupBy({ by: ["userId"], where: { type: "EVENING", userId: { in: userIds } }, _min: { createdAt: true } }),
    prisma.task.findMany({
      where: { AND: [tasksWhere, { status: { not: "DONE" } }] },
      select: { status: true, deadline: true, assignee: { select: { id: true, name: true, timezone: true } } },
    }),
    prisma.task.findMany({
      where: { AND: [tasksWhere, { status: "DONE", deadline: { not: null }, completedAt: { gte: since, lte: now } }] },
      select: { deadline: true, completedAt: true, assignee: { select: { timezone: true } } },
    }),
    prisma.blocker.findMany({
      where: { task: tasksWhere, resolvedAt: { gte: since, lte: now } }, select: { createdAt: true, resolvedAt: true },
    }),
    prisma.blocker.findMany({
      where: { task: tasksWhere, resolvedAt: null },
      select: { id: true, createdAt: true, reason: true, task: { select: { id: true, title: true, assignee: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const workload = new Map<string | null, Workload>();
  const rowFor = (person: { id: string; name: string } | null) => {
    const id = person?.id ?? null;
    let row = workload.get(id);
    if (!row) {
      row = { id, name: person?.name ?? "Без исполнителя", todo: 0, inProgress: 0, blocked: 0, overdue: 0 };
      workload.set(id, row);
    }
    return row;
  };
  users.forEach(rowFor);
  for (const task of openTasks) {
    const row = rowFor(task.assignee);
    if (task.status === "BLOCKED") row.blocked++;
    else if (task.status === "IN_PROGRESS") row.inProgress++;
    else row.todo++;
    if (isOverdue(task, toDateStr(now, safeTimezone(task.assignee?.timezone ?? timezone)))) row.overdue++;
  }
  const total = (row: Workload) => row.todo + row.inProgress + row.blocked;

  const reports = users.map((user) => {
    const zone = safeTimezone(user.timezone);
    const dates = new Set(checkIns.filter(({ userId }) => userId === user.id).map(({ createdAt }) => toDateStr(createdAt, zone)));
    const first = firstReports.find(({ userId }) => userId === user.id)?._min.createdAt;
    return {
      id: user.id,
      name: user.name,
      ...countReportDays({ timezone: zone, workDays: user.workDays }, dates, user.absences, user.pauses, {
        from, today: toDateStr(now, zone), firstReport: first ? toDateStr(first, zone) : null,
      }),
    };
  });

  const blockedMs = resolvedBlockers.map(({ createdAt, resolvedAt }) => resolvedAt!.getTime() - createdAt.getTime());
  return {
    from,
    workload: [...workload.values()].sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name)),
    reports,
    completedWithDeadline: doneWithDeadline.length,
    completedLate: doneWithDeadline.filter(({ deadline, completedAt, assignee }) =>
      toDateStr(completedAt!, safeTimezone(assignee?.timezone ?? timezone)) > deadlineToStr(deadline!)).length,
    resolvedBlockers: blockedMs.length,
    averageBlockedMs: blockedMs.length > 0 ? blockedMs.reduce((sum, ms) => sum + ms, 0) / blockedMs.length : null,
    openBlockers: openBlockers.map((blocker) => ({ ...blocker, ageMs: now.getTime() - blocker.createdAt.getTime() })),
  };
}

export type Analytics = Awaited<ReturnType<typeof getAnalytics>>;
