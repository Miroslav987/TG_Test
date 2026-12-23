import type { Absence, AbsenceType } from "@prisma/client";
import { formatDateStr, toDateStr } from "./dates";

/** Отсутствие в календарных датах сотрудника, без привязки к моменту времени. */
export interface AbsenceDraft {
  type: AbsenceType;
  startDate: string; // yyyy-MM-dd
  endDate: string; // yyyy-MM-dd
  startTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  reason: string | null;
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
