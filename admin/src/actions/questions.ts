"use server";
import {
  getSettings, normalizeTime, prisma, QuestionAudience, QuestionType, RecurrenceInterval, type Prisma,
} from "@standup/shared";
import { fromZonedTime } from "date-fns-tz";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { list, NOT_AVAILABLE, text } from "../lib/form";

type QuestionData = Omit<Prisma.QuestionCreateInput, "targetRoles" | "targetUsers">;
type Parsed = { data: QuestionData; roles: { id: string }[]; users: { id: string }[] };

const oneOf = <T extends string>(options: Record<string, T>, value: string | null): T | null =>
  Object.values(options).find((option) => option === value) ?? null;

/** Возвращает текст ошибки, если форма заполнена не до конца. */
async function readQuestion(formData: FormData): Promise<Parsed | string> {
  const questionText = text(formData, "text");
  const type = oneOf(QuestionType, text(formData, "type"));
  const audience = oneOf(QuestionAudience, text(formData, "audience"));
  if (!questionText) return "Напиши текст вопроса.";
  if (!type || !audience) return NOT_AVAILABLE;

  const hasOptions = type === "SELECT" || type === "MULTI_SELECT";
  const options = hasOptions ? [...new Set((text(formData, "options") ?? "").split(",").map((option) => option.trim()).filter(Boolean))] : [];
  if (hasOptions && options.length < 2) return "Напиши хотя бы два разных варианта ответа через запятую.";

  // Пустой набор получателей означал бы, что вопрос не придёт никому
  const roles = audience === "ROLES" ? await prisma.role.findMany({ where: { id: { in: list(formData, "roleIds") } }, select: { id: true } }) : [];
  const users = audience === "USERS" ? await prisma.user.findMany({ where: { id: { in: list(formData, "userIds") } }, select: { id: true } }) : [];
  if (audience === "ROLES" && roles.length === 0) return "Отметь хотя бы одну роль.";
  if (audience === "USERS" && users.length === 0) return "Отметь хотя бы одного сотрудника.";

  const common = {
    text: questionText, type, options, audience,
    includeInReport: formData.get("includeInReport") === "on",
    remindUntilAnswered: formData.get("remindUntilAnswered") === "on",
  };
  const interval = oneOf(RecurrenceInterval, text(formData, "schedule"));
  if (interval) {
    const recurrenceTime = normalizeTime(text(formData, "recurrenceTime") ?? "");
    const recurrenceDay = interval === "WEEKLY" ? Number(formData.get("recurrenceDay")) : null;
    if (!recurrenceTime || (recurrenceDay !== null && !(recurrenceDay >= 1 && recurrenceDay <= 7))) return "Укажи день и время.";
    return {
      data: { ...common, scheduleType: "RECURRING", recurrenceInterval: interval, recurrenceTime, recurrenceDay, exactTime: null }, roles, users,
    };
  }
  // Время разового вопроса вводят по поясу компании
  const exactTime = fromZonedTime(text(formData, "exactTime") ?? "", (await getSettings()).timezone);
  if (Number.isNaN(exactTime.getTime())) return "Укажи дату и время.";
  return {
    data: { ...common, scheduleType: "EXACT_TIME", exactTime, recurrenceInterval: null, recurrenceTime: null, recurrenceDay: null }, roles, users,
  };
}

export async function createQuestion(formData: FormData) {
  await requireAdmin();
  const question = await readQuestion(formData);
  if (typeof question === "string") return question;
  const { data, roles, users } = question;
  await prisma.question.create({ data: { ...data, targetRoles: { connect: roles }, targetUsers: { connect: users } } });
  revalidatePath("/questions");
}

export async function updateQuestion(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  const question = await readQuestion(formData);
  if (typeof question === "string") return question;
  if (!id || !(await prisma.question.count({ where: { id } }))) return NOT_AVAILABLE;
  const { data, roles, users } = question;
  await prisma.question.update({ where: { id }, data: { ...data, targetRoles: { set: roles }, targetUsers: { set: users } } });
  revalidatePath("/questions");
}

/** Остановленный вопрос бот не задаёт, но ответы на него остаются. */
export async function toggleQuestion(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  if (!id) return NOT_AVAILABLE;
  const { count } = await prisma.question.updateMany({ where: { id }, data: { isActive: formData.get("isActive") !== "true" } });
  if (count === 0) return NOT_AVAILABLE;
  revalidatePath("/questions");
}

export async function deleteQuestion(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "id");
  if (!id) return NOT_AVAILABLE;
  await prisma.question.deleteMany({ where: { id } });
  revalidatePath("/questions");
}
