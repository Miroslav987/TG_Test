import { formatInTimeZone } from "date-fns-tz";

// Пояс передаётся всегда: иначе даты зависели бы от сервера и отличались бы в браузере

export const formatDateTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "dd.MM.yyyy, HH:mm");
export const formatTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "HH:mm");
/** Значение для `<input type="datetime-local">`. */
export const toInputDateTime = (date: Date | string, timezone: string) => formatInTimeZone(date, timezone, "yyyy-MM-dd'T'HH:mm");
