import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { Absence, User } from "@prisma/client";
import { isoDayOf, shiftDateStr, toDateStr } from "./dates";

export type WorkSchedule = Pick<User, "timezone" | "workStart" | "workEnd" | "workDays">;
type AbsencePeriod = Pick<Absence, "type" | "startDate" | "endDate" | "startTime" | "endTime">;

/** Приводит «9:00» или «9.00» к «09:00». Для остального возвращает null. */
export function normalizeTime(input: string): string | null {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(input.trim());
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function minutesInTz(date: Date, timezone: string): number {
  return toMinutes(formatInTimeZone(date, timezone, "HH:mm"));
}

export function isWorkDay(user: WorkSchedule, now: Date): boolean {
  return user.workDays.includes(Number(formatInTimeZone(now, user.timezone, "i")));
}

export function isWorkingTime(user: WorkSchedule, now: Date): boolean {
  if (!isWorkDay(user, now)) return false;
  const current = minutesInTz(now, user.timezone);
  const start = toMinutes(user.workStart);
  const end = toMinutes(user.workEnd);
  // Ночная смена, например 22:00–06:00
  if (start > end) return current >= start || current < end;
  return current >= start && current < end;
}

const coversDate = (absence: Pick<Absence, "startDate" | "endDate">, timezone: string, dateStr: string) =>
  toDateStr(absence.startDate, timezone) <= dateStr && dateStr <= toDateStr(absence.endDate, timezone);

/** Отсутствие на целый день в указанную календарную дату. */
export function findAbsenceOn<T extends Pick<Absence, "type" | "startDate" | "endDate">>(
  absences: T[],
  timezone: string,
  dateStr: string,
): T | undefined {
  return absences.find((absence) => absence.type !== "PARTIAL_HOURS" && coversDate(absence, timezone, dateStr));
}

/** Отсутствие на целый день, в которое попадает сегодняшняя дата сотрудника. */
export const findCurrentAbsence = <T extends Pick<Absence, "type" | "startDate" | "endDate">>(
  absences: T[],
  timezone: string,
  now: Date,
) => findAbsenceOn(absences, timezone, toDateStr(now, timezone));

/** Отсутствия по часам в указанную дату. */
export function findPartialAbsencesOn<T extends AbsencePeriod>(absences: T[], timezone: string, dateStr: string): T[] {
  return absences.filter((absence) =>
    absence.type === "PARTIAL_HOURS" && absence.startTime && absence.endTime && coversDate(absence, timezone, dateStr));
}

/** Непересекающиеся промежутки отсутствий по часам между двумя моментами. */
function partialIntervals(absences: AbsencePeriod[], timezone: string, from: Date, to: Date): [number, number][] {
  const intervals: [number, number][] = [];
  const lastDate = toDateStr(to, timezone);
  for (let date = toDateStr(from, timezone); date <= lastDate; date = shiftDateStr(date, 1)) {
    for (const { startTime, endTime } of findPartialAbsencesOn(absences, timezone, date)) {
      const start = Math.max(fromZonedTime(`${date}T${startTime}:00`, timezone).getTime(), from.getTime());
      const end = Math.min(fromZonedTime(`${date}T${endTime}:00`, timezone).getTime(), to.getTime());
      if (start < end) intervals.push([start, end]);
    }
  }

  const merged: [number, number][] = [];
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Сколько миллисекунд между двумя моментами человек отсутствовал по часам. */
export function partialAbsenceMs(absences: AbsencePeriod[], timezone: string, from: Date, to: Date): number {
  return partialIntervals(absences, timezone, from, to).reduce((sum, [start, end]) => sum + end - start, 0);
}

/** Отошёл на несколько часов прямо сейчас. */
export function isPartiallyAbsent(absences: AbsencePeriod[], timezone: string, now: Date): boolean {
  const current = formatInTimeZone(now, timezone, "HH:mm");
  return findPartialAbsencesOn(absences, timezone, toDateStr(now, timezone))
    .some(({ startTime, endTime }) => startTime! <= current && current < endTime!);
}

const MAX_DAYS_AHEAD = 30;

/** Следующий день после указанного, когда человек работает и не отсутствует. */
export function nextWorkingDate(
  user: WorkSchedule & { absences: Pick<Absence, "type" | "startDate" | "endDate">[] },
  dateStr: string,
): string | null {
  for (let days = 1; days <= MAX_DAYS_AHEAD; days++) {
    const date = shiftDateStr(dateStr, days);
    if (user.workDays.includes(isoDayOf(date)) && !findAbsenceOn(user.absences, user.timezone, date)) return date;
  }
  return null;
}
