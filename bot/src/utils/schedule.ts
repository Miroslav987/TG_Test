import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import {
  isWorkDay, isWorkingTime, minutesInTz, normalizeTime, partialAbsenceMs, startOfDayInTz, toDateStr, toMinutes,
  type Absence, type Question, type User, type WorkSchedule,
} from "@standup/shared";

export { findCurrentAbsence, isWorkDay, isWorkingTime, normalizeTime } from "@standup/shared";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Разовый вопрос актуален сутки: новички не получают все старые опросы сразу. */
export const EXACT_TIME_WINDOW_MS = 24 * HOUR;
/** Сколько времени после назначенного часа ещё пытаемся доставить регулярный вопрос. */
export const RECURRING_WINDOW_MS = 3 * HOUR;

const EVENING_REMINDER_DELAY_MINUTES = 60;
/** Не позже 23:55, иначе при работе до 23:00 и дольше время напоминания не наступит. */
const LATEST_EVENING_REMINDER = 23 * 60 + 55;

/** От начала рабочего дня и до его конца: после работы планировать день уже поздно. */
export function isMorningCheckInTime(user: WorkSchedule, now: Date): boolean {
  return isWorkingTime(user, now) && minutesInTz(now, user.timezone) >= toMinutes(user.workStart);
}

export function isEveningReminderTime(user: WorkSchedule, now: Date): boolean {
  const remindAt = Math.min(toMinutes(user.workEnd) + EVENING_REMINDER_DELAY_MINUTES, LATEST_EVENING_REMINDER);
  return isWorkDay(user, now) && minutesInTz(now, user.timezone) >= remindAt;
}

export function isDigestTime(user: WorkSchedule, digestTime: string, now: Date): boolean {
  return isWorkDay(user, now) && minutesInTz(now, user.timezone) >= toMinutes(digestTime);
}

/**
 * Пора ли отправить вопрос. Возвращает момент, начиная с которого существующая
 * доставка означает «уже отправляли», или null, если отправлять не нужно.
 * Время, когда человек отсутствовал по часам, в окно отправки не засчитывается:
 * вопрос придёт после возвращения, а не пропадёт.
 */
export function getDueSince(question: Question, timezone: string, now: Date, absences: Absence[] = []): Date | null {
  const isInWindow = (from: Date, windowMs: number) => {
    const age = now.getTime() - from.getTime();
    return age >= 0 && age - partialAbsenceMs(absences, timezone, from, now) < windowMs;
  };

  if (question.scheduleType === "EXACT_TIME" && question.exactTime) {
    return isInWindow(question.exactTime, EXACT_TIME_WINDOW_MS) ? new Date(0) : null;
  }

  if (question.scheduleType === "RECURRING" && question.recurrenceTime) {
    const time = normalizeTime(question.recurrenceTime);
    if (!time) return null;
    if (question.recurrenceInterval === "WEEKLY" &&
        question.recurrenceDay !== Number(formatInTimeZone(now, timezone, "i"))) return null;

    const occurrence = fromZonedTime(`${toDateStr(now, timezone)}T${time}:00`, timezone);
    if (!isInWindow(occurrence, RECURRING_WINDOW_MS)) return null;
    // Вопрос создан сегодня позже своего времени: первая отправка в следующий раз
    if (question.createdAt.getTime() >= occurrence.getTime() + MINUTE) return null;
    return startOfDayInTz(now, timezone);
  }

  return null;
}

export function questionAppliesTo(question: Question, user: User & { roles: { id: string }[] }): boolean {
  if (!question.targetUserId && !question.targetRoleId) return true;
  return question.targetUserId === user.id || user.roles.some((role) => role.id === question.targetRoleId);
}
