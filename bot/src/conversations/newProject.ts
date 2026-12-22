import { InlineKeyboard } from "grammy";
import { escapeHtml, prisma, sendTelegramMessage } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { confirm, pickMany, waitForText } from "../utils/dialog";
import { MAX_PROJECT_NAME_LENGTH } from "../utils/text";

export async function newProjectConversation(
  conversation: MyConversation,
  ctx: DialogContext,
  prefill?: { name?: string },
) {
  const user = await conversation.external((outer) => outer.user);

  let name = prefill?.name;
  if (name) {
    if (!(await confirm(conversation, ctx, `Создаю проект «${name}». Всё верно?`, "✅ Создать"))) return;
  } else {
    await ctx.reply("Как назвать проект?\n(или напиши /menu, чтобы отменить)");
    name = await waitForText(conversation, ctx, MAX_PROJECT_NAME_LENGTH);
  }

  const colleagues = await conversation.external(() =>
    prisma.user.findMany({ where: { isActive: true, id: { not: user.id } }, orderBy: { name: "asc" } }));

  let memberIds: string[] = [];
  if (colleagues.length > 0) {
    const picked = await pickMany(conversation, ctx, {
      prompt: "Добавить в проект ещё кого-то? (необязательно)",
      items: colleagues.map((colleague) => ({ id: colleague.id, label: colleague.name })),
      doneLabel: "➡️ Готово",
    });
    if (!picked) return;
    memberIds = picked.map((item) => item.id);
  }

  // Проект создаём последним шагом, чтобы отмена ничего не оставляла в базе
  const projectId = await conversation.external(async () => {
    const project = await prisma.project.create({
      data: { name, tasksRequired: true, users: { connect: [user.id, ...memberIds].map((id) => ({ id })) } },
    });
    return project.id;
  });

  await ctx.reply(`✅ Проект «${name}» создан, ты в нём участник.`, {
    reply_markup: new InlineKeyboard().text("🗑 Удалить проект", `del_project_${projectId}`),
  });

  await conversation.external(async () => {
    for (const member of colleagues) {
      if (memberIds.includes(member.id) && member.telegramId) {
        await sendTelegramMessage(member.telegramId, `📂 Тебя добавили в проект «<b>${escapeHtml(name)}</b>»`);
      }
    }
  });
}
