import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { jwtVerify } from "jose";
import { actorInclude, isManager, prisma } from "@standup/shared";

// Права всегда читаются из базы: если их забрали, следующее же действие отклоняется.
// Каждая страница и каждое серверное действие начинается с одной из функций require*.

/** Текущий пользователь или null. В пределах одного запроса к базе обращается один раз. */
export const getCurrentUser = cache(async () => {
  const session = (await cookies()).get("session")?.value;
  if (!session || !process.env.AUTH_SECRET) return null;
  let userId: string | undefined;
  try {
    const { payload } = await jwtVerify(session, new TextEncoder().encode(process.env.AUTH_SECRET));
    userId = payload.sub;
  } catch {
    return null;
  }
  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, include: actorInclude });
  return user?.isActive ? user : null;
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Первая страница, которая доступна человеку. */
export const homePath = (user: CurrentUser) => (user.isAdmin ? "/" : isManager(user) ? "/daily-reports" : "/my-tasks");

export async function requireUser(): Promise<CurrentUser> {
  // Сессию нужно удалить, иначе страница входа вернёт обратно и получится бесконечный круг
  return (await getCurrentUser()) ?? redirect("/api/auth/logout?error=denied");
}

/** Админ или руководитель проекта. Какие именно проекты ему доступны, проверяет вызывающий. */
export async function requireManager(): Promise<CurrentUser> {
  const user = await requireUser();
  return isManager(user) ? user : redirect(homePath(user));
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  return user.isAdmin ? user : redirect(homePath(user));
}
