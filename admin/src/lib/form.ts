import { deadlineFromStr, isDateStr } from "@standup/shared";

/** Непустая строка из формы или null. */
export function text(formData: FormData, name: string, maxLength = 1000): string | null {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

export function deadline(formData: FormData): Date | null {
  const value = formData.get("deadline");
  return isDateStr(value) ? deadlineFromStr(value) : null;
}

/** Ответ действия, когда записи уже нет или на неё не хватает прав. Различать эти случаи не нужно. */
export const NOT_AVAILABLE = "Запись удалили или к ней больше нет доступа. Обнови страницу.";
export const NO_TITLE = "Напиши название.";
