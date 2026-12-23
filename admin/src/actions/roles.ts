"use server";
import { Prisma, prisma } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { list, NO_TITLE, NOT_AVAILABLE, text } from "../lib/form";

const readUsers = (formData: FormData) =>
  prisma.user.findMany({ where: { id: { in: list(formData, "userIds") } }, select: { id: true } });

/** Названия ролей не повторяются. Возвращает текст ошибки, если такое уже занято. */
async function save(write: () => Promise<unknown>): Promise<string | void> {
  try {
    await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "Роль с таким названием уже есть.";
    throw error;
  }
  revalidatePath("/", "layout");
}

export async function createRole(formData: FormData) {
  await requireAdmin();
  const name = text(formData, "name");
  if (!name) return NO_TITLE;
  const users = await readUsers(formData);
  return save(() => prisma.role.create({ data: { name, users: { connect: users } } }));
}

export async function updateRole(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  const name = text(formData, "name");
  if (!name) return NO_TITLE;
  if (!id || !(await prisma.role.count({ where: { id } }))) return NOT_AVAILABLE;
  const users = await readUsers(formData);
  return save(() => prisma.role.update({ where: { id }, data: { name, users: { set: users } } }));
}

export async function deleteRole(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  if (!id) return NOT_AVAILABLE;
  await prisma.role.deleteMany({ where: { id } });
  revalidatePath("/", "layout");
}
