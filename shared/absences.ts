import type { Absence, AbsenceType } from "@prisma/client";
import { formatDateStr, fromDateStr, isDateStr, toDateStr } from "./dates";

/** Отсутствие в календарных датах сотрудника, без привязки к моменту времени. */
export interface AbsenceDraft {
  type: AbsenceType;
  startDate: string; // yyyy-MM-dd
  endDate: string; // yyyy-MM-dd
  startTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  reason: string | null;
}

export type AbsenceValidation =
  | { ok: true; draft: AbsenceDraft }
  | { ok: false; reason: "UNCLEAR" | "PAST" };

const MAX_REASON_LENGTH = 300;

const isTimeStr = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/**
 * Проверяет ответ модели или форму с сайта: им нельзя доверять ни в формате, ни в смысле.
 * `today` — сегодняшняя дата сотрудника; null, если отметить можно и прошедшие дни.
 * `current` передаётся при изменении: начало уже идущего отсутствия может быть
 * в прошлом, если его не меняли.
 */
export function validateAbsence(raw: any, today: string | null, current?: AbsenceDraft): AbsenceValidation {
  const unclear = { ok: false, reason: "UNCLEAR" } as const;
  if (!raw || typeof raw !== "object" || raw.error) return unclear;
  if (!["FULL_DAY", "RANGE", "PARTIAL_HOURS"].includes(raw.type)) return unclear;

  const startDate = raw.startDate;
  const endDate = raw.endDate ?? startDate;
  if (!isDateStr(startDate) || !isDateStr(endDate) || endDate < startDate) return unclear;

  const isPartial = raw.type === "PARTIAL_HOURS";
  if (isPartial && !(isTimeStr(raw.startTime) && isTimeStr(raw.endTime) && raw.startTime < raw.endTime)) return unclear;

  if (today !== null) {
    if (endDate < today) return { ok: false, reason: "PAST" };
    if (startDate < today && startDate !== current?.startDate) return { ok: false, reason: "PAST" };
  }

  return {
    ok: true,
    draft: {
      type: isPartial ? "PARTIAL_HOURS" : startDate === endDate ? "FULL_DAY" : "RANGE",
      startDate,
      endDate,
      startTime: isPartial ? raw.startTime : null,
      endTime: isPartial ? raw.endTime : null,
      reason: typeof raw.reason === "string" && raw.reason.trim() ? raw.reason.trim().slice(0, MAX_REASON_LENGTH) : null,
    },
  };
}

/** Поля для записи в базу: даты становятся полночью в поясе сотрудника. */
export function toAbsenceData(draft: AbsenceDraft, timezone: string) {
  return {
    ...draft,
    startDate: fromDateStr(draft.startDate, timezone),
    endDate: fromDateStr(draft.endDate, timezone),
  };
}

export function toDraft(absence: Absence, timezone: string): AbsenceDraft {
  return {
    type: absence.type,
    startDate: toDateStr(absence.startDate, timezone),
    endDate: toDateStr(absence.endDate, timezone),
    startTime: absence.startTime,
    endTime: absence.endTime,
    reason: absence.reason,
  };
}

export function formatDraft(draft: AbsenceDraft): string {
  const start = formatDateStr(draft.startDate);
  const end = formatDateStr(draft.endDate);
  if (draft.type === "FULL_DAY") return `на весь день ${start}`;
  if (draft.type === "RANGE") return `с ${start} по ${end}`;
  const days = start === end ? start : `${start} – ${end}`;
  return `${days} с ${draft.startTime} до ${draft.endTime}`;
}

export const formatAbsence = (absence: Absence, timezone: string) => formatDraft(toDraft(absence, timezone));
