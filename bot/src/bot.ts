import { Bot, session, type ApiClientOptions, type BotError } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { conversations, createConversation, type ConversationBuilder, type ConversationData, type VersionedState } from "@grammyjs/conversations";
import { sequentialize } from "@grammyjs/runner";
import type { DialogContext, MyContext, SessionData } from "./context";
import { answerBlockerConversation } from "./conversations/answerBlocker";
import { absenceConversation } from "./conversations/absence";
import { assignTaskConversation } from "./conversations/assignTask";
import { customQuestionConversation } from "./conversations/customQuestion";
import { editTaskConversation } from "./conversations/editTask";
import { eveningConversation } from "./conversations/evening";
import { manageAbsenceConversation } from "./conversations/manageAbsence";
import { morningConversation } from "./conversations/morning";
import { newProjectConversation } from "./conversations/newProject";
import { newQuestionConversation } from "./conversations/newQuestion";
import { newTaskConversation } from "./conversations/newTask";
import { nothingDoneReasonConversation } from "./conversations/nothingDoneReason";
import { pauseConversation } from "./conversations/pause";
import { viewReportsConversation } from "./conversations/viewReports";
import { absenceActions, absenceHandlers } from "./handlers/absences";
import { generalHandlers } from "./handlers/general";
import { intentHandlers } from "./handlers/intents";
import { projectActions, projectHandlers } from "./handlers/projects";
import { questionHandlers } from "./handlers/questions";
import { surveyHandlers } from "./handlers/surveys";
import { taskActions, taskHandlers } from "./handlers/tasks";
import { isMenuText } from "./menu";
import { requireUser } from "./middleware/access";
import { markBotBlocked, markBotUnblocked } from "./services/notify";
import { createStateStorage, getConversationsVersion } from "./storage";
import { isBlockedError } from "./utils/telegramErrors";

const DIALOGS: Record<string, ConversationBuilder<MyContext, DialogContext>> = {
  absence: absenceConversation,
  answerBlocker: answerBlockerConversation,
  assignTask: assignTaskConversation,
  customQuestion: customQuestionConversation,
  editTask: editTaskConversation,
  evening: eveningConversation,
  manageAbsence: manageAbsenceConversation,
  morning: morningConversation,
  newProject: newProjectConversation,
  newQuestion: newQuestionConversation,
  newTask: newTaskConversation,
  nothingDoneReason: nothingDoneReasonConversation,
  pause: pauseConversation,
  viewReports: viewReportsConversation,
};

/** Забытый диалог закрывается сам, и сообщение обрабатывается как обычное. */
const DIALOG_TIMEOUT_MS = 6 * 60 * 60 * 1000;

/** Кнопки, которые открывают новый диалог и поэтому прерывают текущий. */
const DIALOG_BUTTONS = /^(start_morning|start_evening|nothing_done|ans_custom_|edit_task_|task_date_|task_proj_|blk_ans_|abs_|intent_)/;

export async function handleBotError({ error, ctx }: BotError<MyContext>): Promise<void> {
  if (isBlockedError(error)) {
    if (ctx.from) await markBotBlocked(ctx.from.id).catch(() => {});
    return;
  }
  console.error(`Ошибка в апдейте ${ctx.update.update_id}:`, error);
  if (ctx.callbackQuery) await ctx.answerCallbackQuery().catch(() => {});
  if (ctx.chat?.type === "private") {
    await ctx.reply("Что-то пошло не так, действие прервано. Попробуй ещё раз или открой /menu.").catch(() => {});
  }
}

export function createBot(token: string, client?: ApiClientOptions): Bot<MyContext> {
  const bot = new Bot<MyContext>(token, { client });
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 60 }));

  // Бот работает только в личных чатах
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === "private") await next();
  });
  // Чаты обрабатываются параллельно, сообщения внутри одного чата строго по очереди
  bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

  bot.on("my_chat_member", async (ctx) => {
    if (ctx.myChatMember.new_chat_member.status === "kicked") await markBotBlocked(ctx.from.id);
    else await markBotUnblocked(ctx.from.id);
  });

  bot.use(requireUser);
  bot.use(session<SessionData, MyContext>({
    initial: () => ({}),
    storage: createStateStorage<SessionData>("session"),
  }));

  bot.use(taskActions, projectActions, absenceActions);

  bot.use(conversations<MyContext, DialogContext>({
    storage: {
      type: "key",
      version: getConversationsVersion(),
      adapter: createStateStorage<VersionedState<ConversationData>>("conversation"),
    },
  }));
  bot.use(async (ctx, next) => {
    const text = ctx.message?.text;
    const data = ctx.callbackQuery?.data;
    if ((text && isMenuText(text)) || (data && DIALOG_BUTTONS.test(data))) await ctx.conversation.exitAll();
    await next();
  });
  for (const [id, dialog] of Object.entries(DIALOGS)) {
    bot.use(createConversation(dialog, { id, maxMillisecondsToWait: DIALOG_TIMEOUT_MS }));
  }

  // intentHandlers последним: он забирает любой оставшийся текст
  bot.use(generalHandlers, taskHandlers, projectHandlers, absenceHandlers, surveyHandlers, questionHandlers, intentHandlers);

  bot.on("callback_query", (ctx) => ctx.answerCallbackQuery("Эта кнопка уже неактуальна. Открой /menu.").catch(() => {}));

  bot.catch(handleBotError);
  return bot;
}
