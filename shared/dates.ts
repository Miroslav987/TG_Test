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
