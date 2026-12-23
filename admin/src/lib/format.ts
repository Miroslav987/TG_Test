import { formatInTimeZone } from "date-fns-tz";

// Пояс передаётся всегда: иначе даты зависели бы от сервера и отличались бы в браузере

export const formatDateTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "dd.MM.yyyy, HH:mm");
export const formatTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "HH:mm");
/** Значение для `<input type="datetime-local">`. */
export const toInputDateTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "yyyy-MM-dd'T'HH:mm");

/** Дни недели: 1 — понедельник, 7 — воскресенье. */
export const DAY_NAMES = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

/** `[1, 2, 3, 4, 5, 7]` → `Пн–Пт, Вс` */
export function formatWorkDays(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (const day of sorted) {
    const last = ranges.at(-1);
    if (last && last[1] === day - 1) last[1] = day;
    else ranges.push([day, day]);
  }
  return ranges
    .map(([from, to]) => (from === to ? DAY_NAMES[from] : `${DAY_NAMES[from]}${to - from > 1 ? "–" : ", "}${DAY_NAMES[to]}`))
    .join(", ") || "Без рабочих дней";
}

/** `plural(3, "задача", "задачи", "задач")` → `3 задачи` */
export function plural(count: number, one: string, few: string, many: string): string {
  const [tens, units] = [count % 100, count % 10];
  const isTeen = tens > 10 && tens < 20;
  return `${count} ${!isTeen && units === 1 ? one : !isTeen && units > 1 && units < 5 ? few : many}`;
}
