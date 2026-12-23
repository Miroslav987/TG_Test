import { InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import {
  getGeminiModel, parseModelJson, shiftDateStr, toDateStr, validateAbsence, type AbsenceDraft, type AbsenceValidation,
} from "@standup/shared";

export {
  formatAbsence, formatDraft, toAbsenceData, toDraft, validateAbsence, type AbsenceDraft, type AbsenceValidation,
} from "@standup/shared";

const CANCEL_WORDS = ["стой", "отмена", "нет", "cancel"];

export const isCancelWord = (text: string) => CANCEL_WORDS.includes(text.trim().toLowerCase());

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
