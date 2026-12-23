import { findCurrentAbsence, formatDateStr, prisma, safeTimezone, toDateStr, type Prisma } from "@standup/shared";

export interface PersonOption {
  id: string;
  name: string;
  /** Дата возвращения, если человек сегодня отсутствует. */
  awayUntil: string | null;
}

/** Активные сотрудники для выпадающих списков, с отметкой об отсутствии сегодня. */
export async function listPeople(where: Prisma.UserWhereInput = {}): Promise<PersonOption[]> {
  const now = new Date();
  const users = await prisma.user.findMany({
    where: { AND: [{ isActive: true }, where] },
    include: { absences: { where: { status: "ACTIVE" } } },
    orderBy: { name: "asc" },
  });
  return users.map((user) => {
    const timezone = safeTimezone(user.timezone);
    const absence = findCurrentAbsence(user.absences, timezone, now);
    return { id: user.id, name: user.name, awayUntil: absence ? formatDateStr(toDateStr(absence.endDate, timezone)) : null };
  });
}
