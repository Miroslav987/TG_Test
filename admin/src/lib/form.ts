import { deadlineFromStr, isDateStr } from "@standup/shared/dates";

/** Непустая строка из формы или null. */
export function text(formData: FormData, name: string, maxLength = 1000): string | null {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

/** Все отмеченные значения поля, без повторов. */
export const list = (formData: FormData, name: string): string[] =>
  [...new Set(formData.getAll(name).filter((value): value is string => typeof value === "string" && value !== ""))];

export function deadline(formData: FormData): Date | null {
  const value = formData.get("deadline");
  return isDateStr(value) ? deadlineFromStr(value) : null;
}

/** Ответ действия, когда записи уже нет или на неё не хватает прав. Различать эти случаи не нужно. */
export const NOT_AVAILABLE = "Запись удалили или к ней больше нет доступа. Обнови страницу.";
export const NO_TITLE = "Напиши название.";

/** Что сделать с открытыми задачами человека, который уходит: значение поля `handOver`. */
export const KEEP_TASKS = "keep";
export const UNASSIGN_TASKS = "none";
