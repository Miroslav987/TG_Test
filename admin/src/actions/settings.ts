"use server";
import { normalizeTime, prisma, safeTimezone, SETTINGS_ID } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "../lib/auth";
import { text } from "../lib/form";

export async function updateSettings(formData: FormData) {
  await requireAdmin();
  const timezone = text(formData, "timezone");
  const digestTime = normalizeTime(text(formData, "digestTime") ?? "");
  if (!timezone || safeTimezone(timezone) !== timezone || !digestTime) return "Проверь часовой пояс и время сводки.";
  const data = { timezone, digestTime, digestEnabled: formData.get("digestEnabled") === "on" };
  await prisma.settings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...data }, update: data });
  revalidatePath("/", "layout");
}
