import { findCurrentAbsence, formatDateStr, prisma, safeTimezone, toDateStr, type Prisma } from "@standup/shared";

/** Активные сотрудники для выбора в диалоге. `awayUntil` заполнен, если человек сегодня отсутствует. */
export async function listColleagues(where: Prisma.UserWhereInput, now = new Date()) {
  const users = await prisma.user.findMany({
    where: { AND: [{ isActive: true }, where] },
    include: { absences: { where: { status: "ACTIVE" } } },
    orderBy: { name: "asc" },
  });
  return users.map(({ id, name, absences, ...user }) => {
    const timezone = safeTimezone(user.timezone);
    const absence = findCurrentAbsence(absences, timezone, now);
    return { id, name, awayUntil: absence ? formatDateStr(toDateStr(absence.endDate, timezone)) : null };
  });
}
