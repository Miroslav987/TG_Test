import { createTask, deadlineFromStr, prisma, toDateStr } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { buildCreatedCard } from "../services/taskCards";
import { extractDeadline } from "../utils/deadline";
import { pickProject, waitForText } from "../utils/dialog";
import { MAX_TITLE_LENGTH } from "../utils/text";

export async function newTaskConversation(
  conversation: MyConversation,
  ctx: DialogContext,
  prefill?: { title?: string; deadline?: string | null },
) {
  const user = await conversation.external((outer) => outer.user);
  const projects = await conversation.external(() =>
    prisma.project.findMany({
      where: { isActive: true, users: { some: { id: user.id } } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }));

  let projectId: string | null = null;
  if (projects.length === 0) {
    await ctx.reply("У тебя пока нет активных проектов. Создаю личную задачу.");
  } else {
    const project = await pickProject(conversation, ctx, "Для какого проекта задача?", projects);
    if (!project) return;
    projectId = project.id;
  }

  let title = prefill?.title;
  let deadline = prefill?.deadline ?? null;
  if (!title) {
    await ctx.reply("Что нужно сделать? Можно сразу со сроком, например «сделать макет до пятницы».\n(или напиши /menu, чтобы отменить)");
    const text = await waitForText(conversation, ctx, MAX_TITLE_LENGTH);
    const today = toDateStr(new Date(await conversation.now()), user.timezone);
    ({ title, deadline } = await conversation.external(() => extractDeadline(text, today)));
  }

  const card = await conversation.external(async () => {
    const task = await createTask({
      title, projectId, assigneeId: user.id, createdById: user.id, deadline: deadline ? deadlineFromStr(deadline) : null,
    });
    const { text, keyboard } = await buildCreatedCard(task.id, user.id);
    // Результат сохраняется в состоянии диалога, поэтому возвращаем простые данные, а не объект клавиатуры
    return { text, buttons: keyboard.inline_keyboard };
  });
  await ctx.reply(card.text, { reply_markup: { inline_keyboard: card.buttons } });
}
