import { prisma, type Prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { pickOne, pickProject, waitForText } from "../utils/dialog";
import { MAX_QUESTION_LENGTH, MAX_TITLE_LENGTH } from "../utils/text";

export async function morningConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);
  const projects = await conversation.external(() =>
    prisma.project.findMany({ where: { isActive: true, users: { some: { id: user.id } } }, orderBy: { name: "asc" } }));

  await ctx.reply("Давай составим план на день! 📝");

  let projectId: string | null = null;
  if (projects.length > 0) {
    const picked = await pickProject(conversation, ctx, "Над каким проектом сегодня работаешь?", projects);
    if (!picked) return;
    projectId = picked.id;
  }

  // В базу пишем одним разом в конце, чтобы отмена не оставляла пустой чек-ин
  const save = (plan: { answer?: string; newTask?: string; taskId?: string }) =>
    conversation.external(() => {
      const operations: Prisma.PrismaPromise<unknown>[] = [
        prisma.checkIn.create({
          data: {
            userId: user.id,
            type: "MORNING",
            ...(plan.answer ? { answers: { create: { userId: user.id, value: plan.answer } } } : {}),
          },
        }),
      ];
      if (plan.taskId) {
        operations.push(prisma.task.updateMany({ where: { id: plan.taskId }, data: { status: "IN_PROGRESS" } }));
      }
      if (plan.newTask) {
        operations.push(prisma.task.create({
          data: { title: plan.newTask, projectId, assigneeId: user.id, status: "IN_PROGRESS", createdById: user.id },
        }));
      }
      return prisma.$transaction(operations).then(() => undefined);
    });

  const tasksRequired = projects.find((project) => project.id === projectId)?.tasksRequired ?? true;

  if (!tasksRequired) {
    await ctx.reply("Что планируешь делать сегодня?\n(или напиши /menu, чтобы отменить)");
    await save({ answer: await waitForText(conversation, ctx, MAX_QUESTION_LENGTH) });
  } else {
    const tasks = projectId === null ? [] : await conversation.external(() =>
      prisma.task.findMany({ where: { projectId, assigneeId: user.id, status: { not: "DONE" } } }));

    let taskId: string | undefined;
    if (tasks.length > 0) {
      const picked = await pickOne(conversation, ctx, {
        prompt: "Выбери задачу на сегодня (или введи новую):",
        items: tasks.map(({ id, title }) => ({ id, label: title })),
        extra: [{ id: "custom", label: "👉 Напишу текстом" }],
      });
      if (!picked) return;
      if (picked.id !== "custom") taskId = picked.id;
    }

    if (taskId) {
      await save({ taskId });
    } else {
      await ctx.reply(tasks.length > 0
        ? "Кратко опиши задачу:\n(или напиши /menu, чтобы отменить)"
        : "Открытых задач нет. Опиши кратко, что планируешь делать:\n(или напиши /menu, чтобы отменить)");
      await save({ newTask: await waitForText(conversation, ctx, MAX_TITLE_LENGTH) });
    }
  }

  await ctx.reply("✅ Утренний план сохранен. Продуктивного дня!");
}
