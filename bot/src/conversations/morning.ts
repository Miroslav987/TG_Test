import { createTask, deadlineFromStr, openTasksForPlan, prisma, toDateStr, updateTask } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { deadlineMark, extractDeadline } from "../utils/deadline";
import { pickMany, pickProject, waitForText, type PickItem } from "../utils/dialog";
import { MAX_QUESTION_LENGTH, MAX_TITLE_LENGTH, truncate } from "../utils/text";

interface PlannedNewTask {
  title: string;
  projectId: string | null;
  deadline: string | null;
}

export async function morningConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);
  const today = toDateStr(new Date(await conversation.now()), user.timezone);
  const projects = await conversation.external(() =>
    prisma.project.findMany({ where: { isActive: true, users: { some: { id: user.id } } }, orderBy: { name: "asc" } }));

  // Если ни один проект не ведёт задачи, достаточно плана одним сообщением
  if (projects.length > 0 && projects.every((project) => !project.tasksRequired)) {
    await ctx.reply("Что планируешь делать сегодня?\n(или напиши /menu, чтобы отменить)");
    const answer = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
    await conversation.external(() =>
      prisma.checkIn.create({
        data: { userId: user.id, type: "MORNING", answers: { create: { userId: user.id, value: answer } } },
      }).then(() => undefined));
    await ctx.reply("✅ Утренний план сохранен. Продуктивного дня!");
    return;
  }

  const tasks = await conversation.external(() => openTasksForPlan(user.id));
  const added = new Map<string, PlannedNewTask>();

  const addTask = async (text: string): Promise<PickItem | null> => {
    if (text.length > MAX_TITLE_LENGTH) {
      await ctx.reply(`Слишком длинно: ${text.length} символов, а можно до ${MAX_TITLE_LENGTH}. Напиши короче.`);
      return null;
    }
    let projectId: string | null = null;
    if (projects.length === 1) projectId = projects[0].id;
    else if (projects.length > 1) {
      const project = await pickProject(conversation, ctx, `К какому проекту отнести «${truncate(text, 200)}»?`, projects);
      if (!project) return null;
      projectId = project.id;
    }
    const { title, deadline } = await conversation.external(() => extractDeadline(text, today));
    const id = `new_${added.size}`;
    added.set(id, { title, projectId, deadline });
    return { id, label: `🆕 ${title}` };
  };

  let picked: PickItem[] | null = [];
  let prompt = tasks.length > 0
    ? "🌅 План на день. Отметь задачи, которыми займёшься сегодня. Новую просто напиши или надиктуй."
    : "🌅 План на день. Открытых задач нет: напиши или надиктуй, что планируешь сделать. Можно несколько сообщений.";
  let items = tasks.map((task) => ({
    id: task.id,
    label: `${task.status === "BLOCKED" ? "⛔ " : ""}${truncate(task.title, 40)}${task.project ? ` · ${truncate(task.project.name, 15)}` : ""}` +
      (deadlineMark(task, today).includes("просрочено") ? " 🔥" : ""),
  }));
  while (picked !== null && picked.length === 0) {
    picked = await pickMany(conversation, ctx, { prompt, items, doneLabel: "➡️ Готово", onText: addTask });
    prompt = "Отметь хотя бы одну задачу или напиши новую:";
    // Добавленное раньше остаётся в списке, даже если с него сняли галочку
    items = [...items, ...[...added].filter(([id]) => !items.some((item) => item.id === id))
      .map(([id, { title }]) => ({ id, label: `🆕 ${title}` }))];
  }
  if (!picked) return;

  const pickedIds = picked.map(({ id }) => id);
  const newTasks = pickedIds.flatMap((id) => added.get(id) ?? []);
  const existingIds = pickedIds.filter((id) => !added.has(id));

  // В базу пишем одним разом в конце, чтобы отмена не оставляла пустой чек-ин
  const planned = await conversation.external(() =>
    prisma.$transaction(async (tx) => {
      const ids: string[] = [];
      for (const { title, projectId, deadline } of newTasks) {
        const task = await createTask({
          title, projectId, assigneeId: user.id, createdById: user.id, status: "IN_PROGRESS",
          deadline: deadline ? deadlineFromStr(deadline) : null,
        }, tx);
        ids.push(task.id);
      }
      for (const task of await tx.task.findMany({ where: { id: { in: existingIds } } })) {
        // Заблокированная задача остаётся заблокированной: план не снимает препятствие
        if (task.status === "TODO") await updateTask(task.id, { status: "IN_PROGRESS" }, user.id, tx);
        ids.push(task.id);
      }
      await tx.checkIn.create({
        data: { userId: user.id, type: "MORNING", plannedTasks: { connect: ids.map((id) => ({ id })) } },
      });
      return ids.length;
    }));

  await ctx.reply(`✅ Утренний план сохранен, задач: ${planned}. Вечером сверимся. Продуктивного дня!`);
}
