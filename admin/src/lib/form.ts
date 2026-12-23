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
