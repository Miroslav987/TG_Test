import { InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import {
  fromDateStr, getGeminiModel, isDateStr, parseModelJson, shiftDateStr, toDateStr, type AbsenceDraft,
} from "@standup/shared";
import { truncate } from "./text";

export { formatAbsence, formatDraft, toDraft, type AbsenceDraft } from "@standup/shared";

export type AbsenceValidation =
  | { ok: true; draft: AbsenceDraft }
  | { ok: false; reason: "UNCLEAR" | "PAST" };

const MAX_REASON_LENGTH = 300;
const CANCEL_WORDS = ["стой", "отмена", "нет", "cancel"];

export const isCancelWord = (text: string) => CANCEL_WORDS.includes(text.trim().toLowerCase());

const isTimeStr = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/**
 * Проверяет ответ модели: ему нельзя доверять ни в формате, ни в смысле.
 * `current` передаётся при изменении: начало уже идущего отсутствия может быть
 * в прошлом, если его не меняли.
 */
export function validateAbsence(raw: any, today: string, current?: AbsenceDraft): AbsenceValidation {
  const unclear = { ok: false, reason: "UNCLEAR" } as const;
  if (!raw || typeof raw !== "object" || raw.error) return unclear;
  if (!["FULL_DAY", "RANGE", "PARTIAL_HOURS"].includes(raw.type)) return unclear;

  const startDate = raw.startDate;
  const endDate = raw.endDate ?? startDate;
  if (!isDateStr(startDate) || !isDateStr(endDate) || endDate < startDate) return unclear;

  const isPartial = raw.type === "PARTIAL_HOURS";
  if (isPartial && !(isTimeStr(raw.startTime) && isTimeStr(raw.endTime) && raw.startTime < raw.endTime)) return unclear;

  if (endDate < today) return { ok: false, reason: "PAST" };
  if (startDate < today && startDate !== current?.startDate) return { ok: false, reason: "PAST" };

  return {
    ok: true,
    draft: {
      type: isPartial ? "PARTIAL_HOURS" : startDate === endDate ? "FULL_DAY" : "RANGE",
      startDate,
      endDate,
      startTime: isPartial ? raw.startTime : null,
      endTime: isPartial ? raw.endTime : null,
      reason: typeof raw.reason === "string" && raw.reason.trim() ? truncate(raw.reason.trim(), MAX_REASON_LENGTH) : null,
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

export function shiftDraft(draft: AbsenceDraft, days: number): AbsenceDraft {
  return { ...draft, startDate: shiftDateStr(draft.startDate, days), endDate: shiftDateStr(draft.endDate, days) };
}

export function absenceKeyboard(absenceId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("📅 Перенести", `abs_resched_${absenceId}`)
    .text("✏️ Изменить", `abs_edit_${absenceId}`).row()
    .text("🗑 Удалить", `abs_del_${absenceId}`);
}

export async function parseAbsenceWithGemini(
  userInput: string,
  now: Date,
  timezone: string,
  current?: AbsenceDraft,
): Promise<AbsenceValidation> {
  const today = toDateStr(now, timezone);
  let prompt = `Сегодняшняя дата (в часовом поясе ${timezone}): ${today}, день недели (1 = понедельник): ${formatInTimeZone(now, timezone, "i")}.\n`;
  if (current) {
    prompt += `У пользователя УЖЕ ЕСТЬ отсутствие: ${JSON.stringify(current)}.\n`;
    prompt += `Пользователь просит изменить его: "${userInput}"\n`;
    prompt += `Верни ОБНОВЛЁННЫЕ данные (если что-то не меняется, оставь старым).\n`;
  } else {
    prompt += `Сотрудник написал: "${userInput}"\n`;
  }

  prompt += `
  Разбери сообщение и верни СТРОГО валидный JSON без markdown-обёртки:
  {
    "type": "FULL_DAY" | "RANGE" | "PARTIAL_HOURS",
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "startTime": "HH:mm" | null,
    "endTime": "HH:mm" | null,
    "reason": "краткая причина" | null
  }
  Правила:
  - Если один день -> FULL_DAY, endDate равен startDate.
  - Если несколько дней -> RANGE.
  - Если с часами -> PARTIAL_HOURS.
  - Если сообщение не похоже на отсутствие или перенос -> {"error": true}.`;

  const result = await getGeminiModel().generateContent(prompt);
  return validateAbsence(parseModelJson(result.response.text()), today, current);
}
