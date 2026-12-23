import { Composer, InlineKeyboard } from "grammy";
import { answerDataQuestion, formatDateStr, webAppRow, type DataAnswer } from "@standup/shared";
import type { MyContext } from "../context";
import { joinLines, MAX_MESSAGE_LENGTH, truncate } from "../utils/text";

/** Вопросы к данным: «чем занимался Азамат на прошлой неделе?» */
export const questionHandlers = new Composer<MyContext>();

const MAX_ANSWER_LENGTH = 2_800;
const MAX_SOURCES = 12;
const MAX_NAMES_LENGTH = 200;
const BUTTONS_IN_ROW = 4;

function formatAnswer(answer: DataAnswer): { text: string; keyboard?: InlineKeyboard } {
  if (!answer.ok) {
    return { text: `Не нашёл среди доступных тебе сотрудников и проектов: ${truncate(answer.unknownNames.join(", "), MAX_NAMES_LENGTH)}.` };
  }
  const { from, to, text, sources, isPartial, unknownNames } = answer;
  const lines = [`🔎 ${from === to ? formatDateStr(from) : `${formatDateStr(from)} – ${formatDateStr(to)}`}`, "", truncate(text, MAX_ANSWER_LENGTH)];
  if (unknownNames.length > 0) lines.push("", `⚠️ Не нашёл: ${truncate(unknownNames.join(", "), MAX_NAMES_LENGTH)}`);
  if (isPartial) lines.push("", "⚠️ Записей слишком много, учтены не все. Задай вопрос точнее: о ком и за какой период.");
  if (sources.length === 0) return { text: joinLines(lines, MAX_MESSAGE_LENGTH) };

  const shown = sources.slice(0, MAX_SOURCES);
  lines.push("", "Источники:", ...shown.map(({ label }, index) => `[${index + 1}] ${truncate(label, 90)}`));
  if (sources.length > shown.length) lines.push(`…и ещё ${sources.length - shown.length}`);
  const buttons = shown.flatMap(({ path }, index) => (path ? webAppRow(`Открыть [${index + 1}]`, path).flat() : []));
  const rows = Array.from({ length: Math.ceil(buttons.length / BUTTONS_IN_ROW) }, (_, row) =>
    buttons.slice(row * BUTTONS_IN_ROW, (row + 1) * BUTTONS_IN_ROW));
  return { text: joinLines(lines, MAX_MESSAGE_LENGTH), keyboard: rows.length > 0 ? new InlineKeyboard(rows) : undefined };
}

export async function askData(ctx: MyContext, question: string): Promise<void> {
  const waitMessage = await ctx.reply("⏳ Смотрю отчёты и задачи...");
  const answer = await answerDataQuestion(ctx.user, question, new Date()).catch((error) => {
    console.error("Не удалось ответить на вопрос к данным:", error);
    return null;
  });
  await ctx.api.deleteMessage(ctx.chat!.id, waitMessage.message_id).catch(() => {});
  if (!answer) {
    await ctx.reply("Не получилось подготовить ответ. Попробуй ещё раз чуть позже.");
    return;
  }
  const { text, keyboard } = formatAnswer(answer);
  await ctx.reply(text, { reply_markup: keyboard });
}

questionHandlers.command("ask", async (ctx) => {
  const question = ctx.match.trim();
  if (question) return askData(ctx, question);
  await ctx.reply("Напиши вопрос после команды, например:\n/ask чем занимался Азамат на прошлой неделе?");
});
