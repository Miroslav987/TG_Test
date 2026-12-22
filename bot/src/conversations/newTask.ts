import { prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { confirm, pickProject, waitForText } from "../utils/dialog";
import { MAX_TITLE_LENGTH } from "../utils/text";

export async function newTaskConversation(
  conversation: MyConversation,
  ctx: DialogContext,
  prefill?: { title?: string; projectId?: string },
) {
  const user = await conversation.external((outer) => outer.user);
  const projects = await conversation.external(() =>
    prisma.project.findMany({
      where: { isActive: true, users: { some: { id: user.id } } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }));

  let project: { id: string | null; name: string } | null | undefined =
    projects.find(({ id }) => id === prefill?.projectId);
  if (!project && projects.length === 0) {
    await ctx.reply("У тебя пока нет активных проектов. Создаю личную задачу.");
    project = { id: null, name: "личная" };
  }
  project ??= await pickProject(conversation, ctx, "Для какого проекта задача?", projects);
  if (!project) return;
  const { id: projectId, name: projectName } = project;

  let title = prefill?.title;
  if (title) {
    const where = projectId ? `в проекте «${projectName}»` : "без проекта (личная)";
    if (!(await confirm(conversation, ctx, `Создаю задачу «${title}» ${where}. Всё верно?`, "✅ Создать"))) return;
  } else {
    await ctx.reply("Что нужно сделать?\n(или напиши /menu, чтобы отменить)");
    title = await waitForText(conversation, ctx, MAX_TITLE_LENGTH);
  }

  await conversation.external(() =>
    prisma.task.create({ data: { title, projectId, assigneeId: user.id, status: "TODO", createdById: user.id } }));

  await ctx.reply(projectId
    ? `✅ Задача «${title}» добавлена в проект «${projectName}»`
    : `✅ Задача «${title}» добавлена (личная)`);
}
