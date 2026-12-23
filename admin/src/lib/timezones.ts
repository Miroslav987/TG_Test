import { formatInTimeZone } from "date-fns-tz";
import { safeTimezone } from "@standup/shared/dates";

const CITIES: Record<string, string> = {
  "Europe/Moscow": "Москва", "Asia/Bishkek": "Бишкек", "Asia/Almaty": "Алматы",
  "Asia/Tashkent": "Ташкент", "Asia/Tbilisi": "Тбилиси", "Asia/Yerevan": "Ереван",
  "Europe/Kyiv": "Киев", "Europe/London": "Лондон", "UTC": "Всемирное время",
};

export const TIMEZONES = Object.keys(CITIES);

/** Список для выбора. Текущее значение остаётся в нём, даже если оно нестандартное. */
export const timezoneOptions = (current: string) => (TIMEZONES.includes(current) ? TIMEZONES : [current, ...TIMEZONES]);

/** `Asia/Bishkek` → `Бишкек (UTC+06:00)` */
export function timezoneLabel(timezone: string): string {
  if (safeTimezone(timezone) !== timezone) return timezone;
  return `${CITIES[timezone] ?? timezone} (UTC${formatInTimeZone(new Date(), timezone, "xxx")})`;
}
