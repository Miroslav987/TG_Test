import { InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import { analyzeEveningReport, getPlannedTasks, notifyTasksCompleted, ownTasksWhere, prisma, startOfDayInTz } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import {
  normalizeAnalysis, saveEveningReport, updateStreak, type DraftAction, type DraftTask, type SavedReport,
} from "../services/eveningReport";
import { deleteMessage, explainWith, pickOne, readTextOrVoice } from "../utils/dialog";
import { joinLines, truncate } from "../utils/text";
import { askBlocker } from "./editTask";

// Telegram принимает до 100 кнопок в сообщении, на задачу уходит до трёх
const MAX_TASKS_WITH_BUTTONS = 30;
const MAX_PROJECT_BUTTONS = 90;
const MAX_DRAFT_TITLE_LENGTH = 150;
const MAX_DRAFT_SUMMARY_LENGTH = 800;

const TOGGLED: Record<DraftAction, DraftAction> = {
  DONE: "POSTPONE",
  POSTPONE: "DONE",
  BLOCK: "DONE",
  CREATE_DONE: "CREATE_OPEN",
  CREATE_OPEN: "CREATE_DONE",
};
const SECTIONS: [DraftAction, string][] = [
  ["DONE", "✅ Закрою существующие задачи:"],
  ["CREATE_DONE", "🆕 Создам новые (сразу выполненные):"],
  ["CREATE_OPEN", "🆕 Создам новые (на будущее):"],
  ["BLOCK", "⛔ Отмечу заблокированными:"],
  ["POSTPONE", "➡️ Остаются открытыми:"],
];

export async function eveningConversation(conversation: MyConversation, ctx: DialogContext, initialText?: string) {
  const user = await conversation.external((outer) => outer.user);

  // Отчёт можно сдать в любое время, в том числе дополнить уже сданный
  const { isBeforeEnd, reportedAt } = await conversation.external(async () => {
    const now = new Date();
    const previous = await prisma.checkIn.findFirst({
      where: { userId: user.id, type: "EVENING", createdAt: { gte: startOfDayInTz(now, user.timezone) } },
      orderBy: { createdAt: "desc" },
    });
    return {
      isBeforeEnd: formatInTimeZone(now, user.timezone, "HH:mm") < user.workEnd,
      reportedAt: previous && formatInTimeZone(previous.createdAt, user.timezone, "HH:mm"),
    };
  });
  if (reportedAt) {
    await ctx.reply(`ℹ️ Сегодня ты уже сдавал(а) итоги в ${reportedAt}. Это будет дополнение, серия не изменится.`);
  }

  const openTasks = await conversation.external(() =>
    prisma.task.findMany({
      where: { status: { not: "DONE" }, ...ownTasksWhere(user.id) },
      include: { project: { select: { name: true } } },
    }));
  const projects = await conversation.external(() =>
    prisma.project.findMany({
      where: { users: { some: { id: user.id } }, isActive: true },
      select: { id: true, name: true },
    }));

  const plannedTasks = await conversation.external(() =>
    getPlannedTasks(user.id, startOfDayInTz(new Date(), user.timezone)));
  const plannedDone = plannedTasks.filter((task) => task.status === "DONE");

  let nextRefId = 1;
  // Отчёт начинается с утреннего плана: невыполненное остаётся на виду, даже если о нём не рассказали
  let draftTasks: DraftTask[] = openTasks
    .filter((task) => plannedTasks.some((planned) => planned.id === task.id))
    .map((task) => ({
      refId: nextRefId++, originalId: task.id, action: "POSTPONE", title: task.title, projectId: task.projectId,
    }));
  let summary = "";
  let draftMessageId: number | undefined;
  /** Номер новой задачи, для которой сейчас выбирают проект. */
  let projectForRefId: number | null = null;

  const projectName = (id: string | null) =>
    projects.find((project) => project.id === id)?.name ??
    openTasks.find((task) => task.projectId === id)?.project?.name ??
    "Без проекта";

  const renderDraft = () => {
    const summaryText = summary ? `\n\n📝 Итог: ${truncate(summary, MAX_DRAFT_SUMMARY_LENGTH)}` : "";
    const lines = SECTIONS.flatMap(([action, title]) => {
      const tasks = draftTasks.filter((task) => task.action === action);
      if (tasks.length === 0) return [];
      return [`\n${title}`, ...tasks.map((task) =>
        `   ${task.refId}. ${truncate(task.title, MAX_DRAFT_TITLE_LENGTH)} — ${truncate(projectName(task.projectId), 50)}` +
        (task.action === "BLOCK" && task.reason ? ` (${truncate(task.reason, 100)})` : ""))];
    });
    const list = lines.length > 0 ? joinLines(lines, 3800 - summaryText.length) : "\nПока нет задач.";

    const keyboard = new InlineKeyboard();
    if (projectForRefId !== null) {
      for (const { id, name } of projects.slice(0, MAX_PROJECT_BUTTONS)) {
        keyboard.text(truncate(name, 60), `dsp_${projectForRefId}_${id}`).row();
      }
      keyboard.text("🙋 Без проекта", `dsp_${projectForRefId}_null`).row().text("↩️ Назад", "draft_back");
    } else {
      for (const task of draftTasks.slice(0, MAX_TASKS_WITH_BUTTONS)) {
        const isDone = task.action === "DONE" || task.action === "CREATE_DONE";
        keyboard.text(`🗑 Удалить ${task.refId}`, `draft_del_${task.refId}`);
        if (!task.originalId) keyboard.text(`📂 ${task.refId}`, `draft_proj_${task.refId}`);
        keyboard.text(`${isDone ? "➡️ Перенести" : "✅ Выполнить"} ${task.refId}`, `draft_tog_${task.refId}`).row();
      }
      keyboard
        .text("✅ Всё верно (Сохранить)", "draft_save").row()
        .text("🎙 Добавить ещё (Голос/Текст)", "draft_add").row()
        .text("❌ Отмена", "cancel_flow");
    }

    // Без parse_mode: в названиях задач могут быть любые символы
    return { text: `📋 Предварительный итог дня\n${list}${summaryText}`, options: { reply_markup: keyboard } };
  };

  const sendDraft = async () => {
    const { text, options } = renderDraft();
    draftMessageId = (await ctx.reply(text, options)).message_id;
  };

  const removeDraft = async () => {
    if (draftMessageId) await deleteMessage(ctx, draftMessageId);
    draftMessageId = undefined;
  };

  /** Разбирает рассказ и показывает черновик. Возвращает false, если отчёт отменён. */
  const addToDraft = async (report: string): Promise<boolean> => {
    const waitMessage = await ctx.reply("⏳ Анализирую итоги дня...");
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
      return true;
    }

    summary = [summary, analysis.summary].filter(Boolean).join(" ");
    for (const task of analysis.tasks) {
      const known = task.originalId && draftTasks.find((draft) => draft.originalId === task.originalId);
      if (!known) draftTasks.push({ ...task, refId: nextRefId++ });
      // «Не успел» не отменяет уже отмеченное: модель часто относит сюда всё, о чём не сказали
      else if (task.action !== "POSTPONE") Object.assign(known, { action: task.action, reason: task.reason });
    }

    for (const { title, action } of analysis.unclear) {
      const picked = await pickOne(conversation, ctx, {
        prompt: `Не понял, к какому проекту отнести задачу: «${title}». Выбери:`,
        items: projects.map(({ id, name }) => ({ id, label: name })),
        extra: [{ id: "none", label: "🙋 Без проекта" }, { id: "skip", label: "🗑 Не добавлять" }],
        cancelLabel: "❌ Отменить отчёт",
      });
      if (!picked) return false;
      if (picked.id === "skip") continue;
      draftTasks.push({ refId: nextRefId++, action, title, projectId: picked.id === "none" ? null : picked.id });
    }

    await sendDraft();
    return true;
  };

  if (initialText) {
    if (!(await addToDraft(initialText))) return;
  } else if (plannedTasks.length > 0) {
    const done = plannedDone.map((task) => `✅ ${truncate(task.title, MAX_DRAFT_TITLE_LENGTH)}`);
    const next = draftTasks.length > 0
      ? "\nОтметь ниже, что ещё сделано, или расскажи об этом голосовым или текстом."
      : "\n🎉 План выполнен! Расскажи голосовым или текстом, что ещё было за день, или сразу сохрани отчёт.";
    await ctx.reply(joinLines([`🌅 План на сегодня: сделано ${plannedDone.length} из ${plannedTasks.length}`, ...done, next]));
    await sendDraft();
  } else {
    await ctx.reply(isBeforeEnd
      ? "📝 Можно подвести итоги заранее. Расскажи голосовым или текстом, что уже сделано, что переносится и какие новые задачи появились.\n(или напиши /menu для отмены)"
      : "🌆 Рабочий день подошёл к концу. Расскажи голосовым сообщением или текстом, что успел сделать, что переносится на потом и какие новые задачи появились.\n(или напиши /menu для отмены)");
  }

  let saved: SavedReport | null = null;
  while (!saved) {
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
        saved = await conversation.external(async () => {
          try {
            return await saveEveningReport(user.id, draftTasks, summary);
          } catch (error) {
            console.error("Не удалось сохранить вечерний отчёт:", error);
            return null;
          }
        });
        if (!saved) {
          // Запись атомарная, поэтому повторное нажатие не создаст дублей
          await ctx.reply("Не получилось сохранить отчёт. Черновик на месте, нажми «Сохранить» ещё раз.");
          continue;
        }
        await ctx.api.editMessageReplyMarkup(ctx.chat!.id, draftMessageId!).catch(() => {});
        continue;
      }
      if (data === "draft_add") {
        await removeDraft();
        await ctx.reply("Слушаю! Жду голосовое или текст...");
        continue;
      }

      const [prefix, first, second] = data.split("_");
      const refId = Number(prefix === "dsp" ? first : second);
      if (prefix === "dsp") {
        const task = draftTasks.find((item) => item.refId === refId);
        if (task) task.projectId = second === "null" ? null : second;
        projectForRefId = null;
      } else if (data === "draft_back") {
        projectForRefId = null;
      } else if (data.startsWith("draft_proj_")) {
        projectForRefId = refId;
      } else if (data.startsWith("draft_del_")) {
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
    projectForRefId = null;

    const report = await readTextOrVoice(conversation, ctx, input);
    if (!report) {
      if (draftTasks.length > 0 || summary) await sendDraft();
      continue;
    }

    if (!(await addToDraft(report))) return;
  }

  await ctx.reply(isBeforeEnd
    ? "✨ Итоги сохранены. Вечернее напоминание сегодня не придёт. Появится что-то ещё — нажми «📝 Итоги дня» и дополни."
    : "✨ Итоги дня успешно сохранены! Отдыхай.");

  const streak = await conversation.external(async () => {
    try {
      return await updateStreak(user, new Date());
    } catch (error) {
      console.error("Не удалось обновить серию:", error);
      return null;
    }
  });
  if (streak !== null && streak >= 2) await ctx.reply(`🔥 ${streak} дней подряд без пропусков! Красавчик!`);

  const { completedIds, needHelper } = saved;
  await conversation.external(() => notifyTasksCompleted(completedIds, user));
  for (const { taskId, title, reason } of needHelper) {
    if (!(await askBlocker(conversation, ctx, user, taskId, title, reason))) return;
  }
}
