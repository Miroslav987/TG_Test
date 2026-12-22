import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { startOfDayInTz, toDateStr, type Absence, type Question, type User } from "@standup/shared";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Разовый вопрос актуален сутки: новички не получают все старые опросы сразу. */
export const EXACT_TIME_WINDOW_MS = 24 * HOUR;
/** Сколько времени после назначенного часа ещё пытаемся доставить регулярный вопрос. */
export const RECURRING_WINDOW_MS = 3 * HOUR;

const EVENING_REMINDER_DELAY_MINUTES = 60;
/** Не позже 23:55, иначе при работе до 23:00 и дольше время напоминания не наступит. */
const LATEST_EVENING_REMINDER = 23 * 60 + 55;

type WorkSchedule = Pick<User, "timezone" | "workStart" | "workEnd" | "workDays">;

/** Приводит «9:00» или «9.00» к «09:00». Для остального возвращает null. */
export function normalizeTime(input: string): string | null {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(input.trim());
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesInTz(date: Date, timezone: string): number {
  return toMinutes(formatInTimeZone(date, timezone, "HH:mm"));
}

export function isWorkDay(user: WorkSchedule, now: Date): boolean {
  return user.workDays.includes(Number(formatInTimeZone(now, user.timezone, "i")));
}

export function isWorkingTime(user: WorkSchedule, now: Date): boolean {
  if (!isWorkDay(user, now)) return false;
  const current = minutesInTz(now, user.timezone);
  const start = toMinutes(user.workStart);
  const end = toMinutes(user.workEnd);
  // Ночная смена, например 22:00–06:00
  if (start > end) return current >= start || current < end;
  return current >= start && current < end;
}

export function isMorningCheckInTime(user: WorkSchedule, now: Date): boolean {
  return isWorkDay(user, now) && minutesInTz(now, user.timezone) >= toMinutes(user.workStart);
}

export function isEveningReminderTime(user: WorkSchedule, now: Date): boolean {
  const remindAt = Math.min(toMinutes(user.workEnd) + EVENING_REMINDER_DELAY_MINUTES, LATEST_EVENING_REMINDER);
  return isWorkDay(user, now) && minutesInTz(now, user.timezone) >= remindAt;
}

/** Отсутствие на целый день, в которое попадает сегодняшняя дата сотрудника. */
export function findCurrentAbsence<T extends Pick<Absence, "type" | "startDate" | "endDate">>(
  absences: T[],
  timezone: string,
  now: Date,
): T | undefined {
  const today = toDateStr(now, timezone);
  return absences.find((absence) =>
    absence.type !== "PARTIAL_HOURS" &&
    toDateStr(absence.startDate, timezone) <= today &&
    today <= toDateStr(absence.endDate, timezone));
}

/**
 * Пора ли отправить вопрос. Возвращает момент, начиная с которого существующая
 * доставка означает «уже отправляли», или null, если отправлять не нужно.
 */
export function getDueSince(question: Question, timezone: string, now: Date): Date | null {
  if (question.scheduleType === "EXACT_TIME" && question.exactTime) {
    const age = now.getTime() - question.exactTime.getTime();
    return age >= 0 && age < EXACT_TIME_WINDOW_MS ? new Date(0) : null;
  }

  if (question.scheduleType === "RECURRING" && question.recurrenceTime) {
    const time = normalizeTime(question.recurrenceTime);
    if (!time) return null;
    if (question.recurrenceInterval === "WEEKLY" &&
        question.recurrenceDay !== Number(formatInTimeZone(now, timezone, "i"))) return null;

    const occurrence = fromZonedTime(`${toDateStr(now, timezone)}T${time}:00`, timezone);
    const age = now.getTime() - occurrence.getTime();
    if (age < 0 || age >= RECURRING_WINDOW_MS) return null;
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
