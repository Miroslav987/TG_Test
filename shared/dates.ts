import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const DEFAULT_TIMEZONE = "Asia/Bishkek";

export type ReportPeriod = "today" | "week" | "month";

/** Календарная дата `yyyy-MM-dd` в указанном поясе. */
export function toDateStr(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}

/** Полночь календарной даты `yyyy-MM-dd` в указанном поясе. */
export function fromDateStr(dateStr: string, timezone: string): Date {
  return fromZonedTime(`${dateStr}T00:00:00`, timezone);
}

export function startOfDayInTz(date: Date, timezone: string): Date {
  return fromDateStr(toDateStr(date, timezone), timezone);
}

/** Сдвиг календарной даты. Считается в UTC, поэтому не зависит от перевода часов. */
export function shiftDateStr(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function getPeriodStart(period: ReportPeriod, now: Date, timezone: string): Date {
  const today = toDateStr(now, timezone);
  if (period === "month") return fromDateStr(`${today.slice(0, 7)}-01`, timezone);
  if (period === "week") {
    const isoDay = Number(formatInTimeZone(now, timezone, "i"));
    return fromDateStr(shiftDateStr(today, 1 - isoDay), timezone);
  }
  return fromDateStr(today, timezone);
}

/** Пояс, если он существует, иначе пояс по умолчанию: опечатка в профиле не должна ломать общие страницы и сводки. */
export function safeTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("ru-RU", { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function isDateStr(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // Второе условие отсекает несуществующие даты вроде 2026-02-31
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** `2026-12-25` → `25.12.2026` */
export const formatDateStr = (dateStr: string) => dateStr.split("-").reverse().join(".");

/** День недели календарной даты: 1 — понедельник, 7 — воскресенье. */
export const isoDayOf = (dateStr: string) => new Date(`${dateStr}T00:00:00Z`).getUTCDay() || 7;

// Срок задачи — календарная дата без часов и пояса. В базе это полночь UTC.
export const deadlineFromStr = (dateStr: string) => new Date(`${dateStr}T00:00:00Z`);
export const deadlineToStr = (deadline: Date) => deadline.toISOString().slice(0, 10);
export const formatDeadline = (deadline: Date) => formatDateStr(deadlineToStr(deadline));

export function isOverdue(task: { deadline: Date | null; status: string }, today: string): boolean {
  return task.deadline !== null && task.status !== "DONE" && deadlineToStr(task.deadline) < today;
}
