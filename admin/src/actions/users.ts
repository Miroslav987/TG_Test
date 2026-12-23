"use server";
import { randomBytes } from "node:crypto";
import { getSettings, prisma } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";

/** Без админа, который может войти, управлять системой будет некому. */
async function isLastAdmin(userId: string): Promise<boolean> {
  const admins = await prisma.user.findMany({
    where: { isAdmin: true, isActive: true, telegramId: { not: null } }, select: { id: true },
  });
  return admins.length === 1 && admins[0].id === userId;
}

export async function createUser(formData: FormData) {
  await requireAdmin();
  const name = formData.get("name") as string;
  const inviteToken = randomBytes(16).toString("base64url");
  
  // Собираем массив ID ролей
  const roleIds = formData.getAll("roleIds").map(id => String(id));

  await prisma.user.create({
    data: { 
      name, 
      inviteToken,
      timezone: (await getSettings()).timezone,
      roles: { connect: roleIds.map(id => ({ id })) } // Подключаем выбранные роли
    }
  });
  revalidatePath("/");
}

export async function updateUser(formData: FormData) {
  await requireAdmin();
  const id = formData.get("userId") as string;
  const name = formData.get("name") as string;
  const timezone = formData.get("timezone") as string;
  const workStart = formData.get("workStart") as string;
  const workEnd = formData.get("workEnd") as string;
  const workDays = formData.getAll("workDays").map(Number);
  
  const roleIds = formData.getAll("roleIds").map(id => String(id));

  await prisma.user.update({
    where: { id },
    data: { 
      name, 
      timezone, 
      workStart, 
      workEnd, 
      workDays,
      morningCheckIn: formData.get("morningCheckIn") === "on",
      roles: { set: roleIds.map(id => ({ id })) } // Перезаписываем список ролей
    }
  });
  revalidatePath("/");
}

export async function toggleUserStatus(formData: FormData) {
  await requireAdmin();
  const id = formData.get("userId") as string;
  const isActive = formData.get("isActive") === "true";
  if (isActive && await isLastAdmin(id)) return;

  await prisma.user.update({
    where: { id },
    data: { isActive: !isActive }
  });
  revalidatePath("/");
}

export async function deleteUser(formData: FormData) {
  await requireAdmin();
  const id = formData.get("userId") as string;
  try {
    // Перепроверяем на сервере, что истории реально нет (защита от гонки/хаков)
    const user = await prisma.user.findUnique({
      where: { id },
      include: { _count: { select: { checkIns: true, tasks: true } } }
    });

    if (!user || user._count.checkIns > 0 || user._count.tasks > 0) return;

    await prisma.user.delete({ where: { id } });
  } catch (error) {
    console.error("Ошибка удаления пользователя:", error);
  }
  revalidatePath("/");
}

export async function toggleAdmin(formData: FormData) {
  await requireAdmin();
  const id = formData.get("userId") as string;
  const isAdmin = formData.get("isAdmin") === "true";
  if (isAdmin && await isLastAdmin(id)) return;

  await prisma.user.update({
    where: { id },
    data: { isAdmin: !isAdmin }
  });
  revalidatePath("/");
}
