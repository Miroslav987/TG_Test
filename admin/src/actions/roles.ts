"use server";
import { Prisma, prisma } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { NO_TITLE, NOT_AVAILABLE, text } from "../lib/form";

/** Названия ролей не повторяются. Возвращает текст ошибки, если такое уже занято. */
async function save(write: () => Promise<unknown>): Promise<string | void> {
  try {
    await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "Роль с таким названием уже есть.";
    throw error;
  }
  revalidatePath("/roles");
}

export async function createRole(formData: FormData) {
  await requireAdmin();
  const name = text(formData, "name");
  if (!name) return NO_TITLE;
  return save(() => prisma.role.create({ data: { name } }));
}

export async function updateRole(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  const name = text(formData, "name");
  if (!name) return NO_TITLE;
  if (!id) return NOT_AVAILABLE;
  return save(() => prisma.role.update({ where: { id }, data: { name } }));
}

export async function deleteRole(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  if (!id) return NOT_AVAILABLE;
  await prisma.role.delete({ where: { id } });
  revalidatePath("/roles");
}
