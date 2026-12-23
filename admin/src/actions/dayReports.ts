"use server";
import { nudgeMissing } from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireManager } from "../lib/auth";
import { text } from "../lib/form";

/** Напоминает об отчёте одному человеку или всем, кто его не сдал. Чужих людей отсеивает `nudgeMissing`. */
export async function remindAboutReport(formData: FormData) {
  const user = await requireManager();
  const sent = await nudgeMissing(user, new Date(), text(formData, "userId") ?? undefined);
  revalidatePath("/daily-reports");
  if (sent === 0) return "Напоминание не отправлено: отчёт уже сдан, сегодня уже напоминали или бот не может написать человеку.";
}
