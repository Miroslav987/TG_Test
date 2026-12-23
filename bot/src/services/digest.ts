import { InlineKeyboard, type Api } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import {
  escapeHtml, formatDeadline, formatDraft, getDaySummary, isReachable, prisma, startOfDayInTz, toDateStr, toDraft, webAppRow,
  type Actor, type DaySummary, type User,
} from "@standup/shared";
import { isBlockedError } from "../utils/telegramErrors";
import { joinLines, truncate } from "../utils/text";
import { markBotBlocked } from "./notify";

const MAX_NAMES = 40;
const MAX_TASKS = 8;

type Person = DaySummary["people"][number];

const listNames = (people: Person[], describe = (person: Person) => escapeHtml(truncate(person.user.name, 40))) => {
  const names = people.slice(0, MAX_NAMES).map(describe);
  if (people.length > MAX_NAMES) names.push(`…и ещё ${people.length - MAX_NAMES}`);
  return names.join(", ");
};

/** Кому кнопка напомнит об отчёте: не сдал, доступен в Telegram и это не сам руководитель. */
const peopleToNudge = (summary: DaySummary, actorId: string) =>
  summary.people.filter(({ user, state }) => state === "MISSING" && user.id !== actorId && isReachable(user));

export interface Digest {
  text: string;
  keyboard?: InlineKeyboard;
}

/** Сводка дня для руководителя (HTML). Возвращает null, если рассказывать не о ком. */
export async function buildDigest(actor: Actor, timezone: string, now: Date): Promise<Digest | null> {
  const summary = await getDaySummary(actor, now);
  const { people, blockers, overdue } = summary;
  if (people.length === 0 && blockers.length === 0 && overdue.length === 0) return null;

  const withState = (...states: Person["state"][]) => people.filter(({ state }) => states.includes(state));
  const submitted = withState("SUBMITTED");
  const missing = withState("MISSING");
  const away = withState("ABSENT", "PAUSED");
  const dayOff = withState("DAY_OFF");

  const lines = [`🗞 <b>Сводка за ${formatInTimeZone(now, timezone, "dd.MM.yyyy")}</b>`];
  if (submitted.length > 0) lines.push(`\n✅ <b>Сдали отчёт (${submitted.length}):</b> ${listNames(submitted)}`);
  if (missing.length > 0) {
    lines.push(`\n⏳ <b>Не сдали (${missing.length}):</b> ${listNames(missing, ({ user }) =>
      escapeHtml(truncate(user.name, 40)) + (isReachable(user) ? "" : " (нет связи в Telegram)"))}`);
  } else if (submitted.length > 0) {
    lines.push("\n🎉 Отчёты сдали все, кто сегодня работает");
  }
  if (away.length > 0) {
    lines.push(`\n🏖 <b>Отсутствуют (${away.length}):</b> ${listNames(away, ({ user, absence }) =>
      `${escapeHtml(truncate(user.name, 40))} (${absence ? formatDraft(toDraft(absence, user.timezone)) : "на паузе"})`)}`);
  }
  if (dayOff.length > 0) lines.push(`\n😴 <b>Выходной (${dayOff.length}):</b> ${listNames(dayOff)}`);

  if (blockers.length > 0) {
    lines.push(`\n⛔ <b>Заблокировано (${blockers.length}):</b>`);
    for (const { task, helper, reason, createdAt } of blockers.slice(0, MAX_TASKS)) {
      const waiting = helper ? `, ждёт: ${escapeHtml(truncate(helper.name, 40))}` : "";
      lines.push(`• ${escapeHtml(truncate(task.title, 80))} — ${escapeHtml(truncate(task.assignee?.name ?? "без исполнителя", 40))}` +
        `, с ${formatInTimeZone(createdAt, timezone, "dd.MM")}${waiting}\n   ${escapeHtml(truncate(reason, 120))}`);
    }
    if (blockers.length > MAX_TASKS) lines.push(`…и ещё ${blockers.length - MAX_TASKS}`);
  }
  if (overdue.length > 0) {
    lines.push(`\n🔥 <b>Просрочено (${overdue.length}):</b>`);
    for (const task of overdue.slice(0, MAX_TASKS)) {
      lines.push(`• ${escapeHtml(truncate(task.title, 80))} — ${escapeHtml(truncate(task.assignee?.name ?? "без исполнителя", 40))}` +
        `, срок ${formatDeadline(task.deadline!)}`);
    }
    if (overdue.length > MAX_TASKS) lines.push(`…и ещё ${overdue.length - MAX_TASKS}`);
  }

  const canNudge = peopleToNudge(summary, actor.id).length > 0;
  return {
    text: joinLines(lines),
    // Дата в кнопке: вчерашняя сводка не должна рассылать напоминания за сегодня
    keyboard: buildKeyboard(canNudge ? `nudge_${toDateStr(now, timezone)}` : null),
  };
}

function buildKeyboard(nudgeData: string | null): InlineKeyboard | undefined {
  const rows = [
    ...(nudgeData ? [[InlineKeyboard.text("🔔 Напомнить всем, кто не сдал", nudgeData)]] : []),
    ...webAppRow("📱 Подробнее", "/daily-reports"),
  ];
  return rows.length > 0 ? new InlineKeyboard(rows) : undefined;
}

export const sendDigest = (api: Api, telegramId: bigint, { text, keyboard }: Digest) =>
  api.sendMessage(Number(telegramId), text, { parse_mode: "HTML", reply_markup: keyboard });

/**
 * Напоминает тем, кто не сдал отчёт. Каждому не чаще раза в день, кто бы из
 * руководителей ни нажал кнопку. Возвращает число отправленных сообщений.
 */
export async function nudgeMissing(api: Api, actor: Actor, now: Date): Promise<number> {
  const people = peopleToNudge(await getDaySummary(actor, now), actor.id);
  let sent = 0;
  for (const { user } of people) {
    if (await nudge(api, user, now)) sent++;
  }
  return sent;
}

async function nudge(api: Api, user: User, now: Date): Promise<boolean> {
  // Условие и отметка одним запросом: одновременные нажатия не дадут двух сообщений
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ lastNudgeAt: null }, { lastNudgeAt: { lt: startOfDayInTz(now, user.timezone) } }] },
    data: { lastNudgeAt: now },
  });
  if (count === 0) return false;
  try {
    await api.sendMessage(Number(user.telegramId), "🔔 Руководитель ждёт твой отчёт за сегодня. Расскажи, что сделано, — это займёт минуту.", {
      reply_markup: new InlineKeyboard().text("📊 Заполнить отчет", "start_evening").row().text("🚫 Ничего не делал(а)", "nothing_done"),
    });
    return true;
  } catch (error) {
    if (isBlockedError(error)) await markBotBlocked(user.telegramId!);
    else console.error(`Не удалось напомнить об отчёте ${user.id}:`, error);
    await prisma.user.update({ where: { id: user.id }, data: { lastNudgeAt: user.lastNudgeAt } });
    return false;
  }
}
