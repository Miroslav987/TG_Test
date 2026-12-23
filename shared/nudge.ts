import type { User } from "@prisma/client";
import type { Actor } from "./access";
import { prisma } from "./client";
import { startOfDayInTz } from "./dates";
import { getDaySummary, type DaySummary } from "./daySummary";
import { isReachable } from "./notifications";
import { sendTelegramMessage } from "./telegram";

/** Сегодня этому человеку уже напоминали по кнопке. */
export const isNudgedToday = (user: Pick<User, "lastNudgeAt" | "timezone">, now: Date) =>
  user.lastNudgeAt !== null && user.lastNudgeAt >= startOfDayInTz(now, user.timezone);

/** Кому кнопка напомнит об отчёте: не сдал, доступен в Telegram и это не сам руководитель. */
export const peopleToNudge = (summary: DaySummary, actorId: string) =>
  summary.people.filter(({ user, state }) => state === "MISSING" && user.id !== actorId && isReachable(user));

/**
 * Напоминает тем, кто не сдал отчёт, или только одному из них. Каждому не чаще раза
 * в день, кто бы из руководителей ни нажал кнопку. Возвращает число отправленных сообщений.
 */
export async function nudgeMissing(actor: Actor, now: Date, onlyUserId?: string): Promise<number> {
  const people = peopleToNudge(await getDaySummary(actor, now), actor.id);
  let sent = 0;
  for (const { user } of people) {
    if ((!onlyUserId || user.id === onlyUserId) && await nudge(user, now)) sent++;
  }
  return sent;
}

async function nudge(user: User, now: Date): Promise<boolean> {
  // Условие и отметка одним запросом: одновременные нажатия не дадут двух сообщений
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ lastNudgeAt: null }, { lastNudgeAt: { lt: startOfDayInTz(now, user.timezone) } }] },
    data: { lastNudgeAt: now },
  });
  if (count === 0) return false;
  const isDelivered = await sendTelegramMessage(
    user.telegramId!,
    "🔔 Руководитель ждёт твой отчёт за сегодня. Расскажи, что сделано, — это займёт минуту.",
    [[{ text: "📊 Заполнить отчет", callback_data: "start_evening" }], [{ text: "🚫 Ничего не делал(а)", callback_data: "nothing_done" }]],
  );
  if (!isDelivered) await prisma.user.update({ where: { id: user.id }, data: { lastNudgeAt: user.lastNudgeAt } });
  return isDelivered;
}
