import { createTask, deadlineFromStr, isManager, notifyTaskAssigned, prisma, toDateStr, visibleProjectsWhere } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { listColleagues } from "../services/colleagues";
import { describeDate, extractDeadline } from "../utils/deadline";
import { askDeadline, pickColleague, pickOne, pickProject, waitForText } from "../utils/dialog";
import { MAX_TITLE_LENGTH } from "../utils/text";

export async function assignTaskConversation(conversation: MyConversation, ctx: DialogContext) {
  const manager = await conversation.external((outer) => outer.user);
  if (!isManager(manager)) {
    await ctx.reply("⛔ Эта команда доступна только администраторам и руководителям проектов.");
    return;
  }

  // Руководитель сначала выбирает проект, потому что от него зависит, кому можно поручить задачу
  let project: { id: string | null; name: string } | null = null;
  if (!manager.isAdmin) {
    const picked = await pickOne(conversation, ctx, {
      prompt: "Для какого проекта задача?",
      items: manager.managedProjects.map(({ id, name }) => ({ id, label: name })),
    });
    if (!picked) return;
    project = { id: picked.id, name: picked.label };
  }

  const members = project?.id ? { projects: { some: { id: project.id } } } : {};
  const people = await conversation.external(() => listColleagues({ id: { not: manager.id }, ...members }));
  if (people.length === 0) {
    await ctx.reply(project
      ? "В этом проекте пока нет других участников. Добавить их может администратор."
      : "В системе нет активных сотрудников для назначения задачи.");
    return;
  }

  const assignee = await pickColleague(conversation, ctx, { prompt: "Кому назначить задачу?", people });
  if (!assignee) return;

  if (!project) {
    const projects = await conversation.external(() =>
      prisma.project.findMany({ where: { isActive: true, ...visibleProjectsWhere(manager) }, orderBy: { name: "asc" } }));
    project = await pickProject(conversation, ctx, "Для какого проекта задача?", projects);
    if (!project) return;
  }

  await ctx.reply("Напиши текст задачи, можно сразу со сроком:\n(или напиши /menu, чтобы отменить)");
  const text = await waitForText(conversation, ctx, MAX_TITLE_LENGTH);
  const today = toDateStr(new Date(await conversation.now()), manager.timezone);
  const extracted = await conversation.external(() => extractDeadline(text, today));

  let { deadline }: { deadline: string | null | undefined } = extracted;
  if (!deadline) {
    deadline = await askDeadline(conversation, ctx, "Какой срок?", today);
    if (deadline === undefined) return;
  }

  const projectId = project.id;
  const delivered = await conversation.external(async () => {
    const task = await createTask({
      title: extracted.title,
      projectId,
      assigneeId: assignee.id,
      createdById: manager.id,
      deadline: deadline ? deadlineFromStr(deadline) : null,
    });
    return notifyTaskAssigned(task.id, manager);
  });

  const details = deadline ? ` Срок: ${describeDate(deadline)}.` : "";
  const warning = delivered
    ? ""
    : "\n⚠️ Уведомление не доставлено: сотрудник не привязал Telegram или заблокировал бота.";
  await ctx.reply(`✅ Задача успешно назначена на ${assignee.label}.${details}${warning}`);
}
