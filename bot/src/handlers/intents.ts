import { Composer, InlineKeyboard } from "grammy";
import { getGeminiModel, parseModelJson, prisma } from "@standup/shared";
import type { MyContext } from "../context";
import { getMainMenuKeyboard } from "../menu";
import { formatAbsence } from "../utils/absences";
import { MAX_PROJECT_NAME_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";
import { transcribeVoice } from "../utils/voice";
import { findUpcomingAbsences } from "./absences";
import { showMyProjects } from "./projects";
import { showMyTasks } from "./tasks";

/** Свободный текст и голосовые вне диалогов: бот угадывает намерение и переспрашивает. */
export const intentHandlers = new Composer<MyContext>();

const INTENT_DESCRIPTIONS: Record<string, string> = {
  NEW_TASK: "создать задачу",
  NEW_PROJECT: "создать проект",
  MY_TASKS: "посмотреть свои задачи",
  MY_PROJECTS: "посмотреть свои проекты",
  NEW_ABSENCE: "сообщить о новом отсутствии",
  MODIFY_ABSENCE: "изменить даты/время отсутствия",
  CANCEL_ABSENCE: "отменить отсутствие",
  VIEW_REPORTS: "посмотреть отчёт по сотруднику",
  EVENING_REPORT: "подвести итоги дня",
};

const asText = (value: unknown, maxLength: number) =>
  typeof value === "string" && value.trim() ? truncate(value.trim(), maxLength) : undefined;

async function recognizeIntent(text: string) {
  const prompt = `Проанализируй сообщение пользователя и верни СТРОГО JSON без markdown-обёртки и пояснений:
{
  "intent": "NEW_TASK" | "NEW_PROJECT" | "MY_TASKS" | "MY_PROJECTS" | "NEW_ABSENCE" | "MODIFY_ABSENCE" | "CANCEL_ABSENCE" | "VIEW_REPORTS" | "EVENING_REPORT" | "HELP",
  "taskTitle": "строка или null (только если intent NEW_TASK — сама суть задачи, без упоминания проекта)",
  "projectName": "строка или null (только если intent NEW_TASK и в сообщении явно назван проект)",
  "projectTitle": "строка или null (только если intent NEW_PROJECT — название проекта, если явно названо)"
}
Правило для EVENING_REPORT: выбирай его, если пользователь подводит итоги дня: что сделал, что перенёс, какие новые задачи появились, или отчитывается за день.
Сообщение: «${text}»`;
  const result = await getGeminiModel().generateContent(prompt);
  const parsed = parseModelJson(result.response.text());
  return {
    intent: String(parsed?.intent ?? "").toUpperCase(),
    taskTitle: asText(parsed?.taskTitle, MAX_TITLE_LENGTH),
    projectName: asText(parsed?.projectName, MAX_PROJECT_NAME_LENGTH),
    projectTitle: asText(parsed?.projectTitle, MAX_PROJECT_NAME_LENGTH),
  };
}

function clearPrefill(ctx: MyContext) {
  ctx.session.prefillTitle = undefined;
  ctx.session.prefillProjectId = undefined;
  ctx.session.prefillProjectTitle = undefined;
}

async function handleIncomingText(ctx: MyContext, text: string) {
  ctx.session.intentText = text;
  clearPrefill(ctx);

  const recognized = await recognizeIntent(text).catch((error) => {
    console.warn("Ошибка распознавания намерений:", error);
    return null;
  });

  if (recognized?.intent === "NEW_TASK" && recognized.taskTitle) {
    const { taskTitle, projectName } = recognized;
    const matches = projectName
      ? await prisma.project.findMany({
          where: {
            isActive: true,
            users: { some: { id: ctx.user.id } },
            name: { contains: projectName, mode: "insensitive" },
          },
          take: 2,
        })
      : [];
    const project = matches.length === 1 ? matches[0] : undefined;
    ctx.session.prefillTitle = taskTitle;
    ctx.session.prefillProjectId = project?.id;

    const keyboard = new InlineKeyboard().text("✅ Да, создать", "intent_yes_NEW_TASK_PREFILLED").text("✏️ Не так", "intent_no");
    const where = project ? ` в проекте «${project.name}»` : "";
    await ctx.reply(`Правильно понял: создать задачу «${taskTitle}»${where}?`, { reply_markup: keyboard });
    return;
  }

  if (recognized?.intent === "NEW_PROJECT" && recognized.projectTitle) {
    ctx.session.prefillProjectTitle = recognized.projectTitle;
    const keyboard = new InlineKeyboard().text("✅ Да, создать", "intent_yes_NEW_PROJECT_PREFILLED").text("✏️ Не так", "intent_no");
    await ctx.reply(`Правильно понял: создать проект «${recognized.projectTitle}»?`, { reply_markup: keyboard });
    return;
  }

  const description = recognized && INTENT_DESCRIPTIONS[recognized.intent];
  if (description) {
    const keyboard = new InlineKeyboard().text("✅ Да", `intent_yes_${recognized.intent}`).row().text("❌ Нет, другое", "intent_no");
    await ctx.reply(`Похоже, ты хочешь ${description}. Верно?`, { reply_markup: keyboard });
    return;
  }

  await ctx.reply("Не понял тебя 🙂\nВоспользуйся кнопками внизу экрана или командами.", {
    reply_markup: getMainMenuKeyboard(ctx.user.isAdmin),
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

  const { prefillTitle, prefillProjectId, prefillProjectTitle } = ctx.session;
  clearPrefill(ctx);

  switch (ctx.match[1]) {
    case "NEW_TASK_PREFILLED":
      return ctx.conversation.enter("newTask", { title: prefillTitle, projectId: prefillProjectId });
    case "NEW_PROJECT_PREFILLED":
      return ctx.conversation.enter("newProject", { name: prefillProjectTitle });
    case "NEW_TASK":
      return ctx.conversation.enter("newTask");
    case "NEW_PROJECT":
      return ctx.conversation.enter("newProject");
    case "NEW_ABSENCE":
      return ctx.conversation.enter("absence");
    case "VIEW_REPORTS":
      return ctx.conversation.enter("viewReports");
    case "EVENING_REPORT":
      return ctx.conversation.enter("evening", ctx.session.intentText);
    case "MY_TASKS":
      return showMyTasks(ctx);
    case "MY_PROJECTS":
      await showMyProjects(ctx);
      return;
    case "MODIFY_ABSENCE":
      return chooseAbsence(ctx, "smart");
    case "CANCEL_ABSENCE":
      return chooseAbsence(ctx, "del");
  }
});

intentHandlers.callbackQuery("intent_no", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.deleteMessage().catch(() => {});
  clearPrefill(ctx);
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
