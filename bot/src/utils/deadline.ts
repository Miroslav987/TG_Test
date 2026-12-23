import {
  formatDateStr, formatDeadline, getGeminiModel, isDateStr, isOverdue, isoDayOf, parseModelJson, shiftDateStr, type Task,
} from "@standup/shared";
import { MAX_TITLE_LENGTH, truncate } from "./text";

/** Дальше этого срока дата почти наверняка ошибка распознавания. */
const MAX_DAYS_AHEAD = 3 * 366;

export type DeadlineResult = { ok: true; date: string } | { ok: false; reason: "UNCLEAR" | "PAST" };

/** Проверяет дату от модели: ей нельзя доверять ни в формате, ни в смысле. */
export function validateDeadline(value: unknown, today: string): DeadlineResult {
  if (!isDateStr(value) || value > shiftDateStr(today, MAX_DAYS_AHEAD)) return { ok: false, reason: "UNCLEAR" };
  return value < today ? { ok: false, reason: "PAST" } : { ok: true, date: value };
}

/** Простые записи срока разбираем без модели: «сегодня», «завтра», «25.12», «25.12.2026». */
export function parseSimpleDeadline(text: string, today: string): DeadlineResult | null {
  const input = text.trim().toLowerCase().replace(/^(до|к|на)\s+/, "");
  const words: Record<string, number> = { сегодня: 0, завтра: 1, послезавтра: 2 };
  if (input in words) return { ok: true, date: shiftDateStr(today, words[input]) };

  const match = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?$/.exec(input);
  if (!match) return null;
  const [, day, month, year] = match;
  const toDate = (fullYear: string | number) => `${fullYear}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  if (year) return validateDeadline(toDate(year.length === 2 ? `20${year}` : year), today);
  // Без года берём ближайшую такую дату: в декабре «10.01» — это уже следующий год
  const thisYear = validateDeadline(toDate(today.slice(0, 4)), today);
  return !thisYear.ok && thisYear.reason === "PAST" ? validateDeadline(toDate(Number(today.slice(0, 4)) + 1), today) : thisYear;
}

const describeToday = (today: string) => `Сегодня ${today}, день недели ${isoDayOf(today)} (1 — понедельник, 7 — воскресенье).`;

export const DEADLINE_RULES = `срок в формате "YYYY-MM-DD" или null, если срок не назван. ` +
  `«До пятницы» и «в пятницу» — ближайшая пятница, «на следующей неделе» — её пятница, «до конца месяца» — последний день месяца`;

/** Срок, написанный отдельным сообщением. */
export async function parseDeadline(text: string, today: string): Promise<DeadlineResult> {
  const simple = parseSimpleDeadline(text, today);
  if (simple) return simple;
  const prompt = `${describeToday(today)}
Пользователь назвал срок задачи: «${text}»
Верни СТРОГО JSON без пояснений: {"deadline": ${DEADLINE_RULES}}`;
  const result = await getGeminiModel({ json: true }).generateContent(prompt);
  return validateDeadline(parseModelJson(result.response.text())?.deadline, today);
}

// Границы слов заданы явно: \b не работает с кириллицей
const DATE_HINT = new RegExp(
  "(?<![а-яё])(сегодня|завтра|послезавтра|через|понедельник|вторник|сред[уыеа]|четверг|пятниц|суббот|воскресень|недел|месяц|" +
  "январ|феврал|март|апрел|ма[яй](?![а-яё])|июн|июл|август|сентябр|октябр|ноябр|декабр|числ|срок|дедлайн)" +
  "|(?<!\\d)\\d{1,2}[./]\\d{1,2}(?!\\d)", "i");

/**
 * Отделяет срок от текста задачи: «сделать макет до пятницы» → «сделать макет» и дата.
 * К модели обращается, только если в тексте есть похожее на дату. Если разобрать не
 * вышло, возвращает текст как есть.
 */
export async function extractDeadline(text: string, today: string): Promise<{ title: string; deadline: string | null }> {
  if (!DATE_HINT.test(text)) return { title: text, deadline: null };
  try {
    const prompt = `${describeToday(today)}
Текст задачи: «${text}»
Верни СТРОГО JSON без пояснений:
{"title": "текст задачи без упоминания срока, остальное слово в слово", "deadline": ${DEADLINE_RULES}}`;
    const result = await getGeminiModel({ json: true }).generateContent(prompt);
    const parsed = parseModelJson(result.response.text());
    const deadline = validateDeadline(parsed?.deadline, today);
    if (!deadline.ok) return { title: text, deadline: null };
    const title = typeof parsed?.title === "string" ? parsed.title.trim() : "";
    return { title: truncate(title || text, MAX_TITLE_LENGTH), deadline: deadline.date };
  } catch (error) {
    console.warn("Не удалось выделить срок из задачи:", error);
    return { title: text, deadline: null };
  }
}

const DAY_NAMES = ["", "пн", "вт", "ср", "чт", "пт", "сб", "вс"];

/** `25.12.2026 (пт)` */
export const describeDate = (dateStr: string) => `${formatDateStr(dateStr)} (${DAY_NAMES[isoDayOf(dateStr)]})`;

/** Пометка о сроке для списков: пустая строка, если срока нет. */
export function deadlineMark(task: Pick<Task, "deadline" | "status">, today: string): string {
  if (!task.deadline || task.status === "DONE") return "";
  return isOverdue(task, today) ? ` — 🔥 просрочено, срок ${formatDeadline(task.deadline)}` : ` — 📅 ${formatDeadline(task.deadline)}`;
}
