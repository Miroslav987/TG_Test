"use server";
import {
  escapeHtml, formatDraft, notifyAboutAbsence, notifyAbsenceSetByAdmin, prisma, safeTimezone, toAbsenceData, toDateStr, toDraft,
  validateAbsence, type AbsenceDraft,
} from "@standup/shared";
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "../lib/auth";
import { list, NOT_AVAILABLE, text } from "../lib/form";

const PROBLEMS = {
  PAST: "Эта дата уже прошла. Выбери сегодняшнюю или более позднюю.",
  UNCLEAR: "Проверь даты и время: конец должен быть позже начала.",
};

const readForm = (formData: FormData) => ({
  type: formData.get("isPartial") === "on" ? "PARTIAL_HOURS" : "RANGE",
  startDate: text(formData, "startDate"),
  endDate: text(formData, "endDate"),
  startTime: text(formData, "startTime"),
  endTime: text(formData, "endTime"),
  reason: text(formData, "reason"),
});

/** Прошедшие дни может отметить только администратор, например вчерашнюю болезнь. */
const todayLimit = (actor: CurrentUser, timezone: string) => (actor.isAdmin ? null : toDateStr(new Date(), timezone));

/** Отсутствие, которое человеку можно менять: своё, а администратору — любое. */
async function findManaged(actor: CurrentUser, id: string | null) {
  const absence = id ? await prisma.absence.findUnique({ where: { id }, include: { user: true } }) : null;
  return absence && absence.status === "ACTIVE" && (actor.isAdmin || absence.userId === actor.id) ? absence : null;
}

const withReason = (draft: AbsenceDraft) => `Причина: ${escapeHtml(draft.reason ?? "не указана")}.`;

/** Себе или, если это администратор, сразу нескольким людям. */
export async function createAbsence(formData: FormData) {
  const actor = await requireUser();
  const userIds = actor.isAdmin ? list(formData, "userIds") : [actor.id];
  const users = await prisma.user.findMany({ where: { id: { in: userIds }, isActive: true } });
  if (users.length === 0) return "Отметь хотя бы одного сотрудника.";

  const form = readForm(formData);
  const drafts: { user: (typeof users)[number]; draft: AbsenceDraft }[] = [];
  for (const user of users) {
    const result = validateAbsence(form, todayLimit(actor, safeTimezone(user.timezone)));
    if (!result.ok) return PROBLEMS[result.reason];
    drafts.push({ user, draft: result.draft });
  }
  await prisma.absence.createMany({
    data: drafts.map(({ user, draft }) => ({ ...toAbsenceData(draft, safeTimezone(user.timezone)), userId: user.id })),
  });

  const { draft } = drafts[0];
  if (userIds.includes(actor.id)) {
    await notifyAboutAbsence(actor.id, `🏖 <b>${escapeHtml(actor.name)}</b> указал(а) отсутствие:\n${formatDraft(draft)}.`, withReason(draft));
  }
  await notifyAbsenceSetByAdmin(userIds, actor, `отметил(а) отсутствие: ${formatDraft(draft)}.`);
  revalidatePath("/", "layout");
}

export async function updateAbsence(formData: FormData) {
  const actor = await requireUser();
  const absence = await findManaged(actor, text(formData, "absenceId"));
  if (!absence) return NOT_AVAILABLE;
  const timezone = safeTimezone(absence.user.timezone);
  const before = toDraft(absence, timezone);
  const result = validateAbsence(readForm(formData), todayLimit(actor, timezone), before);
  if (!result.ok) return PROBLEMS[result.reason];

  const { count } = await prisma.absence.updateMany({
    where: { id: absence.id, status: "ACTIVE" }, data: toAbsenceData(result.draft, timezone),
  });
  if (count === 0) return NOT_AVAILABLE;
  const change = [formatDraft(before), formatDraft(result.draft)];
  if (change[0] !== change[1]) {
    if (absence.userId === actor.id) {
      await notifyAboutAbsence(actor.id, `🏖 <b>${escapeHtml(actor.name)}</b> изменил(а) отсутствие.\nБыло: ${change[0]}\nСтало: ${change[1]}`);
    } else await notifyAbsenceSetByAdmin([absence.userId], actor, `изменил(а) отсутствие.\nБыло: ${change[0]}\nСтало: ${change[1]}`);
  }
  revalidatePath("/", "layout");
}

export async function cancelAbsence(formData: FormData) {
  const actor = await requireUser();
  const absence = await findManaged(actor, text(formData, "absenceId"));
  if (!absence) return NOT_AVAILABLE;
  const { count } = await prisma.absence.updateMany({ where: { id: absence.id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
  if (count === 0) return NOT_AVAILABLE;
  const was = formatDraft(toDraft(absence, safeTimezone(absence.user.timezone)));
  if (absence.userId === actor.id) {
    await notifyAboutAbsence(actor.id, `↩️ <b>${escapeHtml(actor.name)}</b> отменил(а) ранее заявленное отсутствие (было: ${was}).`);
  } else await notifyAbsenceSetByAdmin([absence.userId], actor, `отменил(а) отсутствие (было: ${was}).`);
  revalidatePath("/", "layout");
}
