export const MAX_TITLE_LENGTH = 300;
export const MAX_PROJECT_NAME_LENGTH = 100;
export const MAX_QUESTION_LENGTH = 1000;
/** Лимит Telegram 4096, оставляем запас на заголовки. */
export const MAX_MESSAGE_LENGTH = 4000;

export function truncate(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/** Склеивает строки, пока они помещаются в сообщение, остальные заменяет счётчиком. */
export function joinLines(lines: string[], maxLength = MAX_MESSAGE_LENGTH): string {
  const reserve = 30;
  let result = "";
  for (let i = 0; i < lines.length; i++) {
    const next = result ? `${result}\n${lines[i]}` : lines[i];
    const limit = i === lines.length - 1 ? maxLength : maxLength - reserve;
    if (next.length > limit) return `${result}\n…и ещё ${lines.length - i}`;
    result = next;
  }
  return result;
}
