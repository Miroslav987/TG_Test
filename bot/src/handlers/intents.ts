import { Composer, InlineKeyboard } from "grammy";
import { createTask, deadlineFromStr, getGeminiModel, isoDayOf, parseModelJson, prisma, toDateStr } from "@standup/shared";
import type { MyContext } from "../context";
import { getMainMenuKeyboard } from "../menu";
import { buildCreatedCard } from "../services/taskCards";
import { formatAbsence } from "../utils/absences";
import { DEADLINE_RULES, validateDeadline } from "../utils/deadline";
import { MAX_PROJECT_NAME_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";
import { transcribeVoice } from "../utils/voice";
import { findUpcomingAbsences } from "./absences";
import { showHelp } from "./general";
import { showMyProjects } from "./projects";
import { askData } from "./questions";
import { showMyTasks } from "./tasks";

/** Свободный текст и голосовые вне диалогов: бот угадывает намерение и переспрашивает. */
export const intentHandlers = new Composer<MyContext>();

/** Намерения, которые что-то меняют: перед ними переспрашиваем. */
const CONFIRMED_INTENTS: Record<string, string> = {
  MODIFY_ABSENCE: "изменить даты/время отсутствия",
  CANCEL_ABSENCE: "отменить отсутствие",
  EVENING_REPORT: "подвести итоги дня",
};

const asText = (value: unknown, maxLength: number) =>
  typeof value === "string" && value.trim() ? truncate(value.trim(), maxLength) : undefined;

interface UserProject {
  id: string;
  name: string;
}

async function recognizeIntent(text: string, projects: UserProject[], today: string) {
  const prompt = `Сегодня ${today}, день недели ${isoDayOf(today)} (1 — понедельник, 7 — воскресенье).
Проекты пользователя: ${JSON.stringify(projects.map(({ name }) => name))}
Проанализируй сообщение пользователя и верни СТРОГО JSON без markdown-обёртки и пояснений:
{
  "intent": "NEW_TASK" | "NEW_PROJECT" | "MY_TASKS" | "MY_PROJECTS" | "NEW_ABSENCE" | "MODIFY_ABSENCE" | "CANCEL_ABSENCE" | "VIEW_REPORTS" | "EVENING_REPORT" | "ASK_DATA" | "HELP" | "UNKNOWN",
  "taskTitle": "строка или null (только если intent NEW_TASK — сама суть задачи, без упоминания проекта и срока)",
  "projectName": "строка или null (только если intent NEW_TASK и в сообщении явно назван проект: если он есть в списке, возьми название оттуда, иначе — как в сообщении)",
  "deadline": только если intent NEW_TASK — ${DEADLINE_RULES},
  "projectTitle": "строка или null (только если intent NEW_PROJECT — название проекта, если явно названо)"
}
Правило для EVENING_REPORT: выбирай его, если пользователь подводит итоги дня: что сделал, что перенёс, какие новые задачи появились, или отчитывается за день.
Правило для ASK_DATA: вопрос о работе людей или проектов, на который можно ответить по прошлым отчётам и задачам: кто чем занимался, что сделано за период, что мешало, кто отсутствовал. Просьба просто показать список своих открытых задач — это MY_TASKS, а просьба сформировать отчёт — VIEW_REPORTS.
Если сообщение не похоже ни на одно намерение, выбирай UNKNOWN.
Сообщение: «${text}»`;
  const result = await getGeminiModel({ json: true }).generateContent(prompt);
  const parsed = parseModelJson(result.response.text());
  const deadline = validateDeadline(parsed?.deadline, today);
  return {
    intent: String(parsed?.intent ?? "").toUpperCase(),
    taskTitle: asText(parsed?.taskTitle, MAX_TITLE_LENGTH),
    projectName: asText(parsed?.projectName, MAX_PROJECT_NAME_LENGTH),
    deadline: deadline.ok ? deadline.date : null,
    projectTitle: asText(parsed?.projectTitle, MAX_PROJECT_NAME_LENGTH),
  };
}

/** Проект по названию: точное совпадение важнее частичного. Если подходит несколько, не угадываем. */
function findProject(projects: UserProject[], name: string): UserProject | undefined {
  const query = name.toLowerCase();
  const exact = projects.filter((project) => project.name.toLowerCase() === query);
  const matches = exact.length > 0 ? exact : projects.filter((project) => project.name.toLowerCase().includes(query));
  return matches.length === 1 ? matches[0] : undefined;
}

async function createTaskFromText(
  ctx: MyContext,
  { title, projectName, deadline }: { title: string; projectName?: string; deadline: string | null },
  projects: UserProject[],
) {
  const project = projectName ? findProject(projects, projectName) : undefined;
  if (projectName && !project && projects.length > 0) {
    await ctx.reply(`Не нашёл у тебя проект «${projectName}».`);
    await ctx.conversation.enter("newTask", { title, deadline });
    return;
  }
  // Без переспросов: ошибку проще отменить кнопкой, чем подтверждать каждую задачу
  const task = await createTask({
    title,
    projectId: project?.id,
    assigneeId: ctx.user.id,
    createdById: ctx.user.id,
    deadline: deadline ? deadlineFromStr(deadline) : null,
  });
  const card = await buildCreatedCard(task.id, ctx.user.id);
  await ctx.reply(card.text, { reply_markup: card.keyboard });
}

async function handleIncomingText(ctx: MyContext, text: string) {
  ctx.session.intentText = text;

  const projects = await prisma.project.findMany({
    where: { isActive: true, users: { some: { id: ctx.user.id } } },
    select: { id: true, name: true },
  });
  const recognized = await recognizeIntent(text, projects, toDateStr(new Date(), ctx.user.timezone)).catch((error) => {
    console.warn("Ошибка распознавания намерений:", error);
    return null;
  });

  switch (recognized?.intent) {
    case "NEW_TASK": {
      const { taskTitle: title, projectName, deadline } = recognized;
      if (title) await createTaskFromText(ctx, { title, projectName, deadline }, projects);
      else await ctx.conversation.enter("newTask");
      return;
    }
    // Эти диалоги сами показывают, что поняли, и просят подтвердить
    case "NEW_PROJECT":
      await ctx.conversation.enter("newProject", { name: recognized.projectTitle });
      return;
    case "NEW_ABSENCE":
      await ctx.conversation.enter("absence", text);
      return;
    case "VIEW_REPORTS":
      await ctx.conversation.enter("viewReports");
      return;
    // Просмотр ничего не меняет, поэтому показываем сразу
    case "MY_TASKS":
      await showMyTasks(ctx);
      return;
    case "MY_PROJECTS":
      await showMyProjects(ctx);
      return;
    case "ASK_DATA":
      await askData(ctx, text);
      return;
    case "HELP":
      await showHelp(ctx);
      return;
  }

  const description = recognized && CONFIRMED_INTENTS[recognized.intent];
  if (description) {
    const keyboard = new InlineKeyboard().text("✅ Да", `intent_yes_${recognized.intent}`).row().text("❌ Нет, другое", "intent_no");
    await ctx.reply(`Похоже, ты хочешь ${description}. Верно?`, { reply_markup: keyboard });
    return;
  }

  await ctx.reply("Не понял тебя 🙂\nВоспользуйся кнопками внизу экрана или открой /help.", {
    reply_markup: getMainMenuKeyboard(ctx.user),
  });
}

async function chooseAbsence(ctx: MyContext, action: "del" | "smart") {
  const absences = await findUpcomingAbsences(ctx.user);
  if (absences.length === 0) {
    await ctx.reply("У тебя нет активных отсутствий.");
    return;
  }
  if (absences.length === 1) {
    await ctx.conversation.enter("manageAbsence", {
      action, absenceId: absences[0].id, smartText: ctx.session.intentText,
    });
    return;
  }
  await ctx.reply("Какое отсутствие хочешь изменить/отменить?");
  for (const absence of absences) {
    await ctx.reply(formatAbsence(absence, ctx.user.timezone), {
      reply_markup: new InlineKeyboard().text("Выбрать это", `abs_${action}_${absence.id}`),
    });
  }
}

intentHandlers.callbackQuery(/^intent_yes_(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.deleteMessage().catch(() => {});

  switch (ctx.match[1]) {
    case "EVENING_REPORT":
      return ctx.conversation.enter("evening", ctx.session.intentText);
    case "MODIFY_ABSENCE":
      return chooseAbsence(ctx, "smart");
    case "CANCEL_ABSENCE":
      return chooseAbsence(ctx, "del");
  }
});

intentHandlers.callbackQuery("intent_no", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.deleteMessage().catch(() => {});
  await ctx.reply("Хорошо, воспользуйся кнопками внизу или напиши /menu.");
});

intentHandlers.on("message:text", (ctx) => handleIncomingText(ctx, ctx.message.text.trim()));

intentHandlers.on("message:voice", async (ctx) => {
  const waitMessage = await ctx.reply("⏳ Слушаю и расшифровываю...");
  let transcript: string | undefined;
  try {
    transcript = await transcribeVoice((await ctx.getFile()).file_path);
  } catch (error) {
    console.error("Ошибка распознавания голосового:", error);
  }
  await ctx.api.deleteMessage(ctx.chat.id, waitMessage.message_id).catch(() => {});

  if (!transcript) {
    await ctx.reply("Не расслышал, попробуй ещё раз или напиши текстом.");
    return;
  }
  await ctx.reply(`🎤 Понял: «${truncate(transcript, 3900)}»`);
  await handleIncomingText(ctx, transcript);
});
