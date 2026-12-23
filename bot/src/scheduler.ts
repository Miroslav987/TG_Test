import { InlineKeyboard, type Api } from "grammy";
import {
  actorInclude, audienceInclude, blockerKeyboard, deadlineToStr, escapeHtml, getSettings, isManager, isPartiallyAbsent, isReachable,
  nextWorkingDate, normalizeTime, prisma, startOfDayInTz, toDateStr,
  type Absence, type Prisma, type Question, type Settings, type Task, type User, type WithAudience,
} from "@standup/shared";
import { getMainMenuKeyboard } from "./menu";
import { buildDigest, sendDigest } from "./services/digest";
import { markBotBlocked } from "./services/notify";
import { formatAbsence } from "./utils/absences";
import { describeDate } from "./utils/deadline";
import {
  findCurrentAbsence, getDueSince, isDigestTime, isEveningReminderTime, isMorningCheckInTime, isWorkingTime, questionAppliesTo,
} from "./utils/schedule";
import { isBlockedError } from "./utils/telegramErrors";
import { joinLines, MAX_MESSAGE_LENGTH, truncate } from "./utils/text";

const TICK_MS = 60 * 1000;
const REMINDER_INTERVAL_MS = 3 * 60 * 60 * 1000;
const MAX_REMINDERS = 3;

/** Насколько вперёд смотрим на сроки: с запасом на праздники и отпуск перед сроком. */
const DEADLINE_LOOKAHEAD_MS = 30 * 24 * 60 * 60 * 1000;

const userInclude = {
  roles: true, absences: { where: { status: "ACTIVE" } }, ...actorInclude,
} satisfies Prisma.UserInclude;
const blockerInclude = {
  helper: true, reportedBy: true, task: { include: { project: true } },
} satisfies Prisma.BlockerInclude;

type ScheduledUser = Prisma.UserGetPayload<{ include: typeof userInclude }>;
type OpenBlocker = Prisma.BlockerGetPayload<{ include: typeof blockerInclude }>;

/** Данные, общие для всех сотрудников в одном проходе. */
interface TickData {
  questions: (Question & WithAudience)[];
  tasksWithDeadline: Task[];
  blockers: OpenBlocker[];
  settings: Settings;
}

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
        reply_markup: getMainMenuKeyboard(user),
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
        completedAt: { gte: startOfToday },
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
  const since = getDueSince(question, user.timezone, now, user.absences);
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

/**
 * Напоминает о сроках: в последний рабочий день перед сроком и в сам день. Если в этот
 * день человек не работал, второе напоминание придёт, когда вернётся. Все задачи
 * собираем в одно сообщение.
 */
async function remindAboutDeadlines(api: Api, user: ScheduledUser, tasks: Task[], now: Date) {
  const today = toDateStr(now, user.timezone);
  const nextDate = nextWorkingDate(user, today);
  const lines: string[] = [];
  const soon: string[] = [];
  const due: string[] = [];

  for (const task of tasks) {
    // Срок только что поставили, человек о нём и так знает
    if (task.assigneeId !== user.id || (task.deadlineSetAt && toDateStr(task.deadlineSetAt, user.timezone) === today)) continue;
    const deadline = deadlineToStr(task.deadline!);
    if (deadline <= today) {
      if (task.deadlineDayNotifiedAt) continue;
      due.push(task.id);
      lines.push(`${deadline === today ? "🔴 Сегодня" : `🔥 Срок прошёл ${describeDate(deadline)}`}: ${truncate(task.title, 200)}`);
    } else if (!task.deadlineSoonNotifiedAt && nextDate && deadline <= nextDate) {
      soon.push(task.id);
      lines.push(`🟡 ${describeDate(deadline)}: ${truncate(task.title, 200)}`);
    }
  }
  if (lines.length === 0) return;

  const setMarks = (value: Date | null) => prisma.$transaction([
    prisma.task.updateMany({ where: { id: { in: soon } }, data: { deadlineSoonNotifiedAt: value } }),
    prisma.task.updateMany({ where: { id: { in: due } }, data: { deadlineDayNotifiedAt: value } }),
  ]);
  await deliver(
    async () => {
      await setMarks(now);
      return () => setMarks(null);
    },
    () => api.sendMessage(Number(user.telegramId), joinLines(["⏰ Сроки задач", "", ...lines, "", "Закрыть или перенести: «📋 Мои задачи»"])),
  );
}

/** Кому напоминать о блокере: тому, кто может помочь, а если он недоступен — автору. */
const blockerRecipient = ({ helper, reportedBy }: OpenBlocker) => (helper && isReachable(helper) ? helper : reportedBy);

/** Раз в рабочий день, начиная со следующего после того, как о блокере сообщили. */
async function remindAboutBlocker(api: Api, user: ScheduledUser, blocker: OpenBlocker, now: Date) {
  const { id, lastReminderAt, createdAt, task, reason, reportedBy } = blocker;
  if (toDateStr(lastReminderAt ?? createdAt, user.timezone) >= toDateStr(now, user.timezone)) return;

  const setMark = (value: Date | null) => prisma.blocker.updateMany({ where: { id }, data: { lastReminderAt: value } });
  const isHelper = blocker.helperId === user.id;
  const title = isHelper
    ? `⛔ <b>${escapeHtml(reportedBy?.name ?? "Коллега")}</b> всё ещё ждёт твоей помощи`
    : "⛔ Препятствие всё ещё мешает?";
  await deliver(
    async () => {
      await setMark(now);
      return () => setMark(lastReminderAt);
    },
    () => api.sendMessage(
      Number(user.telegramId),
      `${title}\n\nЗадача: ${escapeHtml(task.title)}\nПроект: ${escapeHtml(task.project?.name ?? "Без проекта")}\nЧто мешает: ${escapeHtml(reason)}`,
      {
        parse_mode: "HTML",
        // Автору отвечать некому, ему достаточно отметить решение
        reply_markup: { inline_keyboard: isHelper ? blockerKeyboard(id) : [[blockerKeyboard(id)[0][0]]] },
      },
    ),
  );
}

async function sendDailyDigest(api: Api, user: ScheduledUser, now: Date) {
  const { lastDigestAt } = user;
  if (lastDigestAt && lastDigestAt >= startOfDayInTz(now, user.timezone)) return;

  const setMark = (value: Date | null) => prisma.user.update({ where: { id: user.id }, data: { lastDigestAt: value } });
  const digest = await buildDigest(user, user.timezone, now);
  await deliver(
    async () => {
      await setMark(now);
      return () => setMark(lastDigestAt);
    },
    async () => {
      if (digest) await sendDigest(api, user.telegramId!, digest);
    },
  );
}

async function processUser(api: Api, user: ScheduledUser, { questions, tasksWithDeadline, blockers, settings }: TickData, now: Date) {
  if (user.pausedUntil && user.pausedUntil > now) return;

  const absence = findCurrentAbsence(user.absences, user.timezone, now);
  if (absence) {
    if (isWorkingTime(user, now)) {
      await attempt("актуальность отсутствия", user, () => reconfirmAbsence(api, user, absence, now));
    }
    return;
  }

  // Отошёл на несколько часов: всё, что не отправили сейчас, придёт после возвращения
  if (isPartiallyAbsent(user.absences, user.timezone, now)) return;

  const planEnabled = user.morningCheckIn || process.env.ENABLE_MORNING_CHECKIN === "true";
  if (planEnabled && isMorningCheckInTime(user, now)) {
    await attempt("утренний чек-ин", user, () => sendMorningCheckIn(api, user, now));
  }
  if (isEveningReminderTime(user, now)) {
    await attempt("вечернее напоминание", user, () => sendEveningReminder(api, user, now));
  }

  const canRemind = isWorkingTime(user, now);
  if (canRemind) {
    await attempt("сроки задач", user, () => remindAboutDeadlines(api, user, tasksWithDeadline, now));
    for (const blocker of blockers) {
      if (blockerRecipient(blocker)?.id !== user.id) continue;
      await attempt(`блокер ${blocker.id}`, user, () => remindAboutBlocker(api, user, blocker, now));
    }
  }
  const digestTime = settings.digestEnabled && normalizeTime(settings.digestTime);
  if (digestTime && isManager(user) && isDigestTime(user, digestTime, now)) {
    await attempt("сводка дня", user, () => sendDailyDigest(api, user, now));
  }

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
  const [users, questions, tasksWithDeadline, blockers, settings] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, telegramId: { not: null }, botBlockedAt: null },
      include: userInclude,
    }),
    prisma.question.findMany({
      where: { isActive: true, scheduleType: { in: ["EXACT_TIME", "RECURRING"] } }, include: audienceInclude,
    }),
    prisma.task.findMany({
      where: {
        status: { not: "DONE" },
        assigneeId: { not: null },
        deadline: { lt: new Date(now.getTime() + DEADLINE_LOOKAHEAD_MS) },
        OR: [{ deadlineSoonNotifiedAt: null }, { deadlineDayNotifiedAt: null }],
      },
      orderBy: { deadline: "asc" },
    }),
    prisma.blocker.findMany({ where: { resolvedAt: null }, include: blockerInclude }),
    getSettings(),
  ]);
  const data = { questions, tasksWithDeadline, blockers, settings };

  for (const user of users) {
    try {
      await processUser(api, user, data, now);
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
