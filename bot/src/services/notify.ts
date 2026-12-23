import { isReachable, prisma, sendTelegramMessage } from "@standup/shared";

/** Рассылает сообщение (HTML) всем активным администраторам. */
export async function notifyAdmins(html: string): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, isActive: true, telegramId: { not: null }, botBlockedAt: null },
  });
  for (const admin of admins) {
    await sendTelegramMessage(admin.telegramId!, html);
  }
}

/**
 * Сообщает об отсутствии администраторам и руководителям проектов сотрудника.
 * Причина бывает личной, поэтому её видят только администраторы.
 * Возвращает, кому сообщение дошло, — готовой фразой для ответа сотруднику.
 */
export async function notifyAboutAbsence(userId: string, html: string, reason?: string): Promise<string> {
  const recipients = await prisma.user.findMany({
    where: {
      id: { not: userId },
      OR: [{ isAdmin: true }, { managedProjects: { some: { isActive: true, users: { some: { id: userId } } } } }],
    },
  });
  let admins = 0;
  let managers = 0;
  for (const recipient of recipients.filter(isReachable)) {
    const text = recipient.isAdmin && reason ? `${html}\n${reason}` : html;
    if (!(await sendTelegramMessage(recipient.telegramId!, text))) continue;
    if (recipient.isAdmin) admins++;
    else managers++;
  }
  if (admins && managers) return "Сообщил администраторам и руководителям твоих проектов.";
  if (admins) return "Сообщил администраторам.";
  if (managers) return "Сообщил руководителям твоих проектов.";
  return "";
}

export async function markBotBlocked(telegramId: bigint | number): Promise<void> {
  await prisma.user.updateMany({ where: { telegramId, botBlockedAt: null }, data: { botBlockedAt: new Date() } });
}

export async function markBotUnblocked(telegramId: bigint | number): Promise<void> {
  await prisma.user.updateMany({ where: { telegramId, botBlockedAt: { not: null } }, data: { botBlockedAt: null } });
}
