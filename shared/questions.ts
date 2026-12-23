import type { Prisma, Question } from "@prisma/client";

/** Подключать к запросу вопроса, чтобы узнать, кому он адресован. */
export const audienceInclude = {
  targetRoles: { select: { id: true, name: true }, orderBy: { name: "asc" } },
  targetUsers: { select: { id: true, name: true }, orderBy: { name: "asc" } },
} satisfies Prisma.QuestionInclude;

export type WithAudience = Pick<Question, "audience"> & { targetRoles: { id: string }[]; targetUsers: { id: string }[] };

// Две записи одного правила: для человека, который уже загружен, и для запроса к базе

export function questionAppliesTo(question: WithAudience, user: { id: string; roles: { id: string }[] }): boolean {
  switch (question.audience) {
    case "ALL": return true;
    case "ROLES": return question.targetRoles.some(({ id }) => user.roles.some((role) => role.id === id));
    case "USERS": return question.targetUsers.some(({ id }) => id === user.id);
  }
}

export function audienceWhere(question: WithAudience): Prisma.UserWhereInput {
  switch (question.audience) {
    case "ALL": return {};
    case "ROLES": return { roles: { some: { id: { in: question.targetRoles.map(({ id }) => id) } } } };
    case "USERS": return { id: { in: question.targetUsers.map(({ id }) => id) } };
  }
}
