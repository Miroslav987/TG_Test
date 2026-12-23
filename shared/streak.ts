import type { Absence, Pause, User } from "@prisma/client";
import { prisma } from "./client";
import { fromDateStr, isoDayOf, safeTimezone, shiftDateStr, toDateStr } from "./dates";
import { findAbsenceOn } from "./schedule";

const MAX_STREAK_DAYS = 400;

export const isPausedOn = (pauses: Pick<Pause, "startedAt" | "endsAt">[], timezone: string, dateStr: string) =>
  pauses.some(({ startedAt, endsAt }) => toDateStr(startedAt, timezone) <= dateStr && dateStr <= toDateStr(endsAt, timezone));

/**
 * Сколько отчётов подряд сдано без пропусков. Выходные, отсутствия и дни на паузе
 * серию не прерывают. Сегодняшний день без отчёта её тоже ещё не прерывает.
 */
export function countStreak(
  user: Pick<User, "timezone" | "workDays">,
  reportedDates: Set<string>,
  absences: Pick<Absence, "type" | "startDate" | "endDate">[],
  pauses: Pick<Pause, "startedAt" | "endsAt">[],
  today: string,
): number {
  const { timezone, workDays } = user;
  let streak = 0;
  for (let daysAgo = 0; daysAgo < MAX_STREAK_DAYS; daysAgo++) {
    const date = shiftDateStr(today, -daysAgo);
    if (reportedDates.has(date)) streak++;
    else if (daysAgo > 0 && workDays.includes(isoDayOf(date)) &&
      !findAbsenceOn(absences, timezone, date) && !isPausedOn(pauses, timezone, date)) break;
  }
  return streak;
}

export async function getStreak(user: Pick<User, "id" | "timezone" | "workDays">, now: Date): Promise<number> {
  const timezone = safeTimezone(user.timezone);
  const today = toDateStr(now, timezone);
  const since = fromDateStr(shiftDateStr(today, -MAX_STREAK_DAYS), timezone);
  const [checkIns, absences, pauses] = await Promise.all([
    prisma.checkIn.findMany({
      where: { userId: user.id, type: "EVENING", createdAt: { gte: since, lte: now } }, select: { createdAt: true },
    }),
    prisma.absence.findMany({ where: { userId: user.id, status: "ACTIVE", endDate: { gte: since } } }),
    prisma.pause.findMany({ where: { userId: user.id, endsAt: { gte: since } } }),
  ]);
  const reported = new Set(checkIns.map(({ createdAt }) => toDateStr(createdAt, timezone)));
  return countStreak({ timezone, workDays: user.workDays }, reported, absences, pauses, today);
}
