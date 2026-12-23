import { findCurrentAbsence, formatDateStr, prisma, safeTimezone, toDateStr, type Prisma } from "@standup/shared";

export interface PersonOption {
  id: string;
  name: string;
  /** Названия ролей: по ним людей тоже можно искать. */
  roles: string[];
  /** Дата возвращения, если человек сегодня отсутствует. */
  awayUntil: string | null;
  isActive: boolean;
}

/** Активные сотрудники для выбора, с отметкой об отсутствии сегодня. */
export const listPeople = (where: Prisma.UserWhereInput = {}) => findPeople({ AND: [{ isActive: true }, where] });

export async function findPeople(where: Prisma.UserWhereInput): Promise<PersonOption[]> {
  const now = new Date();
  const users = await prisma.user.findMany({
    where,
    include: { roles: { orderBy: { name: "asc" } }, absences: { where: { status: "ACTIVE" } } },
    orderBy: { name: "asc" },
  });
  return users.map((user) => {
    const timezone = safeTimezone(user.timezone);
    const absence = findCurrentAbsence(user.absences, timezone, now);
    return {
      id: user.id,
      name: user.name,
      roles: user.roles.map((role) => role.name),
      awayUntil: absence ? formatDateStr(toDateStr(absence.endDate, timezone)) : null,
      isActive: user.isActive,
    };
  });
}
