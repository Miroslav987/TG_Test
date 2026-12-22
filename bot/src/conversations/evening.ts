import { InlineKeyboard } from "grammy";
import { analyzeEveningReport, escapeHtml, prisma } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import {
  normalizeAnalysis, saveEveningReport, updateStreak, type DraftAction, type DraftTask,
} from "../services/eveningReport";
import { deleteMessage, explainWith, pickOne } from "../utils/dialog";
import { joinLines, truncate } from "../utils/text";
import { transcribeVoice } from "../utils/voice";

// Telegram принимает до 100 кнопок в сообщении, на задачу уходит две
const MAX_TASKS_WITH_BUTTONS = 45;
const MAX_DRAFT_TITLE_LENGTH = 150;
const MAX_DRAFT_SUMMARY_LENGTH = 800;

const TOGGLED: Record<DraftAction, DraftAction> = {
  DONE: "POSTPONE",
  POSTPONE: "DONE",
  CREATE_DONE: "CREATE_OPEN",
  CREATE_OPEN: "CREATE_DONE",
};
const ICONS: Record<DraftAction, string> = { DONE: "✅", CREATE_DONE: "✅", POSTPONE: "➡️", CREATE_OPEN: "🆕" };

export async function eveningConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);
  const openTasks = await conversation.external(() =>
    prisma.task.findMany({
      where: { status: { not: "DONE" }, OR: [{ assigneeId: user.id }, { assigneeId: null, createdById: user.id }] },
      include: { project: { select: { name: true } } },
    }));
  const projects = await conversation.external(() =>
    prisma.project.findMany({
      where: { users: { some: { id: user.id } }, isActive: true },
      select: { id: true, name: true },
    }));

  let draftTasks: DraftTask[] = [];
  let summary = "";
  let nextRefId = 1;
  let draftMessageId: number | undefined;

  const projectName = (id: string | null) =>
    projects.find((project) => project.id === id)?.name ??
    openTasks.find((task) => task.projectId === id)?.project?.name ??
    "Без проекта";

  const renderDraft = () => {
    const summaryText = summary ? `\n\n📝 Итог: ${escapeHtml(truncate(summary, MAX_DRAFT_SUMMARY_LENGTH))}` : "";
    const lines = draftTasks.map((task) =>
      `${task.refId}. ${ICONS[task.action]} [${escapeHtml(truncate(projectName(task.projectId), 50))}] ` +
      escapeHtml(truncate(task.title, MAX_DRAFT_TITLE_LENGTH)));
    const list = lines.length > 0 ? joinLines(lines, 3800 - summaryText.length) : "Пока нет задач.";

    const keyboard = new InlineKeyboard();
    for (const task of draftTasks.slice(0, MAX_TASKS_WITH_BUTTONS)) {
      const isDone = task.action === "DONE" || task.action === "CREATE_DONE";
      keyboard
        .text(`🗑 Удалить ${task.refId}`, `draft_del_${task.refId}`)
        .text(`${isDone ? "➡️ Перенести" : "✅ Выполнить"} ${task.refId}`, `draft_tog_${task.refId}`).row();
    }
    keyboard
      .text("✅ Всё верно (Сохранить)", "draft_save").row()
      .text("🎙 Добавить ещё (Голос/Текст)", "draft_add").row()
      .text("❌ Отмена", "cancel_flow");

    return {
      text: `📋 <b>Предварительный итог дня:</b>\n\n${list}${summaryText}`,
      options: { reply_markup: keyboard, parse_mode: "HTML" as const },
    };
  };

  const sendDraft = async () => {
    const { text, options } = renderDraft();
    draftMessageId = (await ctx.reply(text, options)).message_id;
  };

  const removeDraft = async () => {
    if (draftMessageId) await deleteMessage(ctx, draftMessageId);
    draftMessageId = undefined;
  };

  await ctx.reply("🌆 Рабочий день подошёл к концу. Расскажи голосовым сообщением или текстом, что успел сделать, что переносится на потом и какие новые задачи появились.\n(или нажми /menu для отмены)");

  while (true) {
    const input = await conversation.waitUntil(
      (c) => Boolean(c.message?.text || c.message?.voice) ||
        (c.callbackQuery?.data !== undefined && c.callbackQuery.message?.message_id === draftMessageId),
      { otherwise: explainWith("Жду голосовое сообщение или текст. Чтобы отменить, отправь /menu.") },
    );

    if (input.callbackQuery) {
      const data = input.callbackQuery.data!;
      await input.answerCallbackQuery().catch(() => {});

      if (data === "cancel_flow") {
        await removeDraft();
        await ctx.reply("❌ Отменено.");
        return;
      }
      if (data === "draft_save") {
        const saved = await conversation.external(async () => {
          try {
            await saveEveningReport(user.id, draftTasks, summary);
            return true;
          } catch (error) {
            console.error("Не удалось сохранить вечерний отчёт:", error);
            return false;
          }
        });
        if (!saved) {
          // Запись атомарная, поэтому повторное нажатие не создаст дублей
          await ctx.reply("Не получилось сохранить отчёт. Черновик на месте, нажми «Сохранить» ещё раз.");
          continue;
        }
        await ctx.api.editMessageReplyMarkup(ctx.chat!.id, draftMessageId!).catch(() => {});
        break;
      }
      if (data === "draft_add") {
        await removeDraft();
        await ctx.reply("Слушаю! Жду голосовое или текст...");
        continue;
      }

      const refId = Number(data.split("_")[2]);
      if (data.startsWith("draft_del_")) {
        draftTasks = draftTasks.filter((task) => task.refId !== refId);
      } else {
        const task = draftTasks.find((item) => item.refId === refId);
        if (task) task.action = TOGGLED[task.action];
      }
      const { text, options } = renderDraft();
      await ctx.api.editMessageText(ctx.chat!.id, draftMessageId!, text, options).catch(() => {});
      continue;
    }

    await removeDraft();
    const waitMessage = await ctx.reply("⏳ Расшифровываю и анализирую...");

    let report = input.message!.text ?? "";
    if (input.message!.voice) {
      try {
        const file = await input.getFile();
        report = await conversation.external(() => transcribeVoice(file.file_path));
      } catch (error) {
        await conversation.error("Ошибка расшифровки вечернего отчёта:", error);
        await deleteMessage(ctx, waitMessage.message_id);
        await ctx.reply("Не смог расшифровать аудио. Попробуй ещё раз или напиши текстом.");
        if (draftTasks.length > 0 || summary) await sendDraft();
        continue;
      }
      await ctx.reply(`🎤 Понял: «${truncate(report, 3900)}»`);
    }

    const analysis = await conversation.external(async () => {
      try {
        return normalizeAnalysis(await analyzeEveningReport(report, openTasks, projects), openTasks, projects);
      } catch (error) {
        console.error("Ошибка анализа вечернего отчёта:", error);
        return null;
      }
    });
    await deleteMessage(ctx, waitMessage.message_id);

    if (!analysis) {
      await ctx.reply("Произошла ошибка при анализе ИИ. Попробуй ещё раз или опиши проще.");
      if (draftTasks.length > 0 || summary) await sendDraft();
      continue;
    }

    summary = [summary, analysis.summary].filter(Boolean).join(" ");
    for (const task of analysis.tasks) {
      if (task.originalId && draftTasks.some((draft) => draft.originalId === task.originalId)) continue;
      draftTasks.push({ ...task, refId: nextRefId++ });
    }

    for (const title of analysis.unclearTitles) {
      const picked = await pickOne(conversation, ctx, {
        prompt: `Не понял, к какому проекту отнести задачу: «${title}». Выбери:`,
        items: projects.map(({ id, name }) => ({ id, label: name })),
        extra: [{ id: "none", label: "🙋 Без проекта" }, { id: "skip", label: "🗑 Не добавлять" }],
        cancelable: false,
      });
      if (!picked || picked.id === "skip") continue;
      draftTasks.push({
        refId: nextRefId++, action: "CREATE_DONE", title, projectId: picked.id === "none" ? null : picked.id,
      });
    }

    await sendDraft();
  }

  await ctx.reply("✨ Итоги дня успешно сохранены! Отдыхай.");

  const streak = await conversation.external(async () => {
    try {
      return await updateStreak(user, new Date());
    } catch (error) {
      console.error("Не удалось обновить серию:", error);
      return null;
    }
  });
  if (streak !== null && streak >= 2) await ctx.reply(`🔥 ${streak} дней подряд без пропусков! Красавчик!`);
}
