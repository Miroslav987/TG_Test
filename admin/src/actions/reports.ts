"use server";
import {
  fromDateStr, generateEmployeeReport, generateProjectReport, getPeriodStart, getSettings, isDateStr, managesProject, prisma,
  safeTimezone, shiftDateStr,
} from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireManager } from "../lib/auth";
import { NOT_AVAILABLE, text } from "../lib/form";

/** Границы периода в указанном поясе. */
function parseDates(formData: FormData, timezone: string) {
  const period = formData.get("period");
  const now = new Date();
  if (period === "custom") {
    const from = formData.get("from");
    const to = formData.get("to");
    const startDate = isDateStr(from) ? fromDateStr(from, timezone) : getPeriodStart("month", now, timezone);
    // Последний день входит целиком: до полуночи следующего
    const endDate = isDateStr(to) ? new Date(fromDateStr(shiftDateStr(to, 1), timezone).getTime() - 1) : now;
    return { startDate, endDate };
  }
  return { startDate: getPeriodStart(period === "month" ? "month" : "week", now, timezone), endDate: now };
}

export async function generateAndSaveReport(formData: FormData) {
  const user = await requireManager();
  const projectId = text(formData, "projectId");
  if (!projectId || !managesProject(user, projectId)) return NOT_AVAILABLE;

  const { timezone } = await getSettings();
  const { startDate, endDate } = parseDates(formData, timezone);
  const content = await generateProjectReport(projectId, startDate, endDate, timezone);

  await prisma.report.create({ data: { projectId, content } });
  revalidatePath("/reports");
}

/** В отчёт по сотруднику попадают все его проекты, поэтому он доступен только админу. */
export async function generateAndSaveEmployeeReport(formData: FormData) {
  await requireAdmin();
  const userId = text(formData, "userId");
  const employee = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
  if (!employee) return NOT_AVAILABLE;

  const timezone = safeTimezone(employee.timezone);
  const { startDate, endDate } = parseDates(formData, timezone);
  const content = await generateEmployeeReport(employee.id, startDate, endDate, timezone);

  await prisma.report.create({ data: { userId: employee.id, content } });
  revalidatePath("/reports");
}
