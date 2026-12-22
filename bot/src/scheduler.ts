import { InlineKeyboard, type Api } from "grammy";
import { prisma, startOfDayInTz, toDateStr, type Absence, type Question, type User } from "@standup/shared";
import { getMainMenuKeyboard } from "./menu";
import { markBotBlocked } from "./services/notify";
import { formatAbsence } from "./utils/absences";
import {
  findCurrentAbsence, getDueSince, isEveningReminderTime, isMorningCheckInTime, isWorkingTime, questionAppliesTo,
} from "./utils/schedule";
import { isBlockedError } from "./utils/telegramErrors";
import { MAX_MESSAGE_LENGTH, truncate } from "./utils/text";

const TICK_MS = 60 * 1000;
const REMINDER_INTERVAL_MS = 3 * 60 * 60 * 1000;
const MAX_REMINDERS = 3;

type ScheduledUser = User & { roles: { id: string }[]; absences: Absence[] };

/**
 * Отправляет с отметкой в базе. Отметка ставится до отправки, чтобы сбой между
 * ними не дал повторных сообщений, и снимается, если отправить не удалось: тогда
 * следующий проход попробует снова.
 */
async function deliver(mark: () => Promise<() => Promise<unknown>>, send: () => Promise<unknown>): Promise<void> {
  const unmark = await mark();
  try {
    await send();
  } catch (error) {
    await unmark();
    throw error;
  }
}

/** Ошибка одного сообщения не мешает остальным. Блокировку бота пробрасываем: писать дальше незачем. */
async function attempt(label: string, user: User, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (isBlockedError(error)) throw error;
    console.error(`Планировщик: «${label}» для ${user.id} не выполнено:`, error);
  }
}

async function reconfirmAbsence(api: Api, user: ScheduledUser, absence: Absence, now: Date) {
  const { lastReconfirmedAt } = absence;
  if (lastReconfirmedAt && toDateStr(lastReconfirmedAt, user.timezone) === toDateStr(now, user.timezone)) return;

  const setMark = (value: Date | null) =>
    prisma.absence.updateMany({ where: { id: absence.id }, data: { lastReconfirmedAt: value } });
  const keyboard = new InlineKeyboard()
    .text("✅ Да, актуально", `absence_yes_${absence.id}`).row()
    .text("❌ Уже не актуально", `absence_no_${absence.id}`);
  await deliver(
    async () => {
      await setMark(now);
      return () => setMark(lastReconfirmedAt);
    },
    () => api.sendMessage(
      Number(user.telegramId),
      `Ты указывал(а), что не будешь работать ${formatAbsence(absence, user.timezone)} — это всё ещё актуально?`,
      { reply_markup: keyboard },
    ),
  );
}

async function sendMorningCheckIn(api: Api, user: ScheduledUser, now: Date) {
  const { lastMorningCheck } = user;
  if (lastMorningCheck && lastMorningCheck >= startOfDayInTz(now, user.timezone)) return;

  const setMark = (value: Date | null) =>
    prisma.user.update({ where: { id: user.id }, data: { lastMorningCheck: value } });
  const chatId = Number(user.telegramId);
  await deliver(
    async () => {
      await setMark(now);
      return () => setMark(lastMorningCheck);
    },
    async () => {
      await api.sendMessage(chatId, "🌅 Доброе утро! Время планировать рабочий день.", {
        reply_markup: getMainMenuKeyboard(user.isAdmin),
      });
      await api.sendMessage(chatId, "👇 Нажми кнопку ниже, чтобы начать чек-ин:", {
        reply_markup: new InlineKeyboard().text("📝 Начать план", "start_morning"),
      });
    },
  );
}

async function hasActivityToday(userId: string, startOfToday: Date): Promise<boolean> {
  const [checkIns, completedTasks, answers] = await Promise.all([
    prisma.checkIn.count({ where: { userId, type: "EVENING", createdAt: { gte: startOfToday } } }),
    prisma.task.count({
      where: {
        status: "DONE",
        updatedAt: { gte: startOfToday },
        OR: [{ assigneeId: userId }, { assigneeId: null, createdById: userId }],
      },
    }),
    prisma.answer.count({ where: { userId, createdAt: { gte: startOfToday } } }),
  ]);
  return checkIns + completedTasks + answers > 0;
}

async function sendEveningReminder(api: Api, user: ScheduledUser, now: Date) {
  const startOfToday = startOfDayInTz(now, user.timezone);
  const { lastEveningReminder } = user;
  if (lastEveningReminder && lastEveningReminder >= startOfToday) return;

  const setMark = (value: Date | null) =>
    prisma.user.update({ where: { id: user.id }, data: { lastEveningReminder: value } });
  if (await hasActivityToday(user.id, startOfToday)) {
    await setMark(now);
    return;
  }

  const keyboard = new InlineKeyboard()
    .text("📊 Заполнить отчет", "start_evening").row()
    .text("🚫 Ничего не делал(а)", "nothing_done");
  await deliver(
    async () => {
      await setMark(now);
      return () => setMark(lastEveningReminder);
    },
    () => api.sendMessage(
      Number(user.telegramId),
      "🔔 Напоминание: ты забыл заполнить вечерний отчёт! Пожалуйста, удели минутку.",
      { reply_markup: keyboard },
    ),
  );
}

// Текст вопроса пишут люди, поэтому отправляем его без parse_mode: разметка в нём не сломает доставку
function sendQuestion(api: Api, user: User, question: Question, title: string) {
  return api.sendMessage(Number(user.telegramId), truncate(`${title}\n\n${question.text}`, MAX_MESSAGE_LENGTH), {
    reply_markup: new InlineKeyboard().text("📝 Ответить", `ans_custom_${question.id}`),
  });
}

async function sendDueQuestion(api: Api, user: ScheduledUser, question: Question, now: Date) {
  const since = getDueSince(question, user.timezone, now);
  if (!since) return;

  const target = { questionId: question.id, userId: user.id };
  const delivered = await prisma.questionDelivery.count({ where: { ...target, createdAt: { gte: since } } });
  if (delivered > 0) return;

  await deliver(
    async () => {
      const { id } = await prisma.questionDelivery.create({ data: { ...target, createdAt: now } });
      return () => prisma.questionDelivery.deleteMany({ where: { id } });
    },
    () => sendQuestion(api, user, question, "🔔 Новый опрос:"),
  );
}

async function remindAboutQuestion(api: Api, user: ScheduledUser, question: Question, now: Date) {
  const target = { questionId: question.id, userId: user.id };
  const delivery = await prisma.questionDelivery.findFirst({ where: target, orderBy: { createdAt: "desc" } });
  if (!delivery || delivery.reminderCount >= MAX_REMINDERS) return;

  const lastSentAt = delivery.lastReminderAt ?? delivery.createdAt;
  if (now.getTime() - lastSentAt.getTime() < REMINDER_INTERVAL_MS) return;
  if (await prisma.answer.count({ where: { ...target, createdAt: { gte: delivery.createdAt } } })) return;

  const { lastReminderAt, reminderCount } = delivery;
  const setMark = (data: { lastReminderAt: Date | null; reminderCount: number }) =>
    prisma.questionDelivery.updateMany({ where: { id: delivery.id }, data });
  await deliver(
    async () => {
      await setMark({ lastReminderAt: now, reminderCount: reminderCount + 1 });
      return () => setMark({ lastReminderAt, reminderCount });
    },
    () => sendQuestion(api, user, question, "🔔 Напоминание! Вы не ответили на опрос:"),
  );
}

async function processUser(api: Api, user: ScheduledUser, questions: Question[], now: Date) {
  if (user.pausedUntil && user.pausedUntil > now) return;

  const absence = findCurrentAbsence(user.absences, user.timezone, now);
  if (absence) {
    if (isWorkingTime(user, now)) {
      await attempt("актуальность отсутствия", user, () => reconfirmAbsence(api, user, absence, now));
    }
    return;
  }

  if (process.env.ENABLE_MORNING_CHECKIN === "true" && isMorningCheckInTime(user, now)) {
    await attempt("утренний чек-ин", user, () => sendMorningCheckIn(api, user, now));
  }
  if (isEveningReminderTime(user, now)) {
    await attempt("вечернее напоминание", user, () => sendEveningReminder(api, user, now));
  }

  const canRemind = isWorkingTime(user, now);
  for (const question of questions) {
    if (!questionAppliesTo(question, user)) continue;
    await attempt(`опрос ${question.id}`, user, () => sendDueQuestion(api, user, question, now));
    if (canRemind && question.remindUntilAnswered) {
      await attempt(`напоминание об опросе ${question.id}`, user, () => remindAboutQuestion(api, user, question, now));
    }
  }
}

/** Один проход планировщика по всем сотрудникам. */
export async function runSchedulerTick(api: Api, now = new Date()): Promise<void> {
  const [users, questions] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, telegramId: { not: null }, botBlockedAt: null },
      include: { roles: true, absences: { where: { status: "ACTIVE" } } },
    }),
    prisma.question.findMany({ where: { scheduleType: { in: ["EXACT_TIME", "RECURRING"] } } }),
  ]);

  for (const user of users) {
    try {
      await processUser(api, user, questions, now);
    } catch (error) {
      if (isBlockedError(error)) {
        console.warn(`Планировщик: ${user.id} заблокировал бота, больше не пишем`);
        await markBotBlocked(user.telegramId!).catch((e) => console.error(e));
      } else {
        console.error(`Планировщик: ошибка для пользователя ${user.id}:`, error);
      }
    }
  }
}

/** Запускает проходы раз в минуту. Возвращает функцию остановки. */
export function startScheduler(api: Api): () => Promise<void> {
  let current: Promise<void> | null = null;

  const timer = setInterval(() => {
    // Долгий проход не должен пересекаться со следующим, иначе возможны дубли
    if (current) return;
    current = runSchedulerTick(api)
      .catch((error) => console.error("Ошибка в планировщике:", error))
      .finally(() => { current = null; });
  }, TICK_MS);

  console.log("⏱ Планировщик запущен");
  return async () => {
    clearInterval(timer);
    await current;
  };
}
