import { prisma, sendTelegramMessage } from "@standup/shared";

/** Рассылает сообщение (HTML) всем активным администраторам. */
export async function notifyAdmins(html: string): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, isActive: true, telegramId: { not: null }, botBlockedAt: null },
  });
  for (const admin of admins) {
    await sendTelegramMessage(admin.telegramId!, html);
  }
}

export async function markBotBlocked(telegramId: bigint | number): Promise<void> {
  await prisma.user.updateMany({ where: { telegramId, botBlockedAt: null }, data: { botBlockedAt: new Date() } });
}

export async function markBotUnblocked(telegramId: bigint | number): Promise<void> {
  await prisma.user.updateMany({ where: { telegramId, botBlockedAt: { not: null } }, data: { botBlockedAt: null } });
}
