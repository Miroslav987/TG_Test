import { InlineKeyboard } from "grammy";
import { formatInTimeZone } from "date-fns-tz";
import { prisma, type Prisma, type QuestionType } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { askButtons, pickOne, waitForText } from "../utils/dialog";
import { normalizeTime } from "../utils/schedule";
import { MAX_QUESTION_LENGTH } from "../utils/text";

const CANCEL = "cancel_flow";
const MAX_OPTIONS = 50;

export async function newQuestionConversation(conversation: MyConversation, ctx: DialogContext) {
  const user = await conversation.external((outer) => outer.user);
  if (!user.isAdmin) {
    await ctx.reply("⛔ Эта команда доступна только администраторам.");
    return;
  }

  const ask = async (text: string, keyboard: InlineKeyboard): Promise<string | null> => {
    const choice = await askButtons(conversation, ctx, text, keyboard.row().text("❌ Отмена", CANCEL));
    if (choice !== CANCEL) return choice;
    await ctx.reply("❌ Отменено.");
    return null;
  };
  const askYesNo = (text: string) => ask(text, new InlineKeyboard().text("Да", "yes").text("Нет", "no"));

  await ctx.reply("Текст вопроса?\n(или напиши /menu, чтобы отменить)");
  const text = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);

  const type = await ask("Тип ответа?", new InlineKeyboard()
    .text("Текст", "TEXT").text("Число", "NUMBER").row()
    .text("Да-Нет", "YES_NO").text("Один вариант", "SELECT").row()
    .text("Несколько вариантов", "MULTI_SELECT"));
  if (!type) return;

  let options: string[] = [];
  if (type === "SELECT" || type === "MULTI_SELECT") {
    await ctx.reply("Введите варианты ответа через запятую:\n(или напиши /menu, чтобы отменить)");
    while (true) {
      const input = await waitForText(conversation, ctx, MAX_QUESTION_LENGTH);
      options = [...new Set(input.split(",").map((option) => option.trim()).filter(Boolean))];
      if (options.length >= 2 && options.length <= MAX_OPTIONS) break;
      await ctx.reply(`Нужно от 2 до ${MAX_OPTIONS} разных вариантов через запятую, например: Да, Нет, Не знаю`);
    }
  }

  const schedule = await ask("Когда отправлять?", new InlineKeyboard()
    .text("Сейчас (разово)", "EXACT_TIME").row()
    .text("Каждый день в это же время", "DAILY").row()
    .text("Каждую неделю в этот день и время", "WEEKLY"));
  if (!schedule) return;

  let recurrence: Pick<Prisma.QuestionUncheckedCreateInput, "recurrenceInterval" | "recurrenceTime" | "recurrenceDay"> = {};
  if (schedule === "DAILY" || schedule === "WEEKLY") {
    await ctx.reply("Во сколько? (например 09:00)\n(или напиши /menu, чтобы отменить)");
    let time: string | null = null;
    while (!time) {
      time = normalizeTime(await waitForText(conversation, ctx, MAX_QUESTION_LENGTH));
      if (!time) await ctx.reply("Не понял время. Напиши часы и минуты через двоеточие, например 09:00 или 18:30:");
    }
    const today = Number(formatInTimeZone(new Date(await conversation.now()), user.timezone, "i"));
    recurrence = {
      recurrenceInterval: schedule,
      recurrenceTime: time,
      recurrenceDay: schedule === "WEEKLY" ? today : null,
    };
  }

  const target = await ask("Кому адресовать?", new InlineKeyboard()
    .text("Всем", "GENERAL").text("По роли", "ROLE").text("Одному человеку", "USER"));
  if (!target) return;

  let targetRoleId: string | null = null;
  let targetUserId: string | null = null;
  if (target === "ROLE") {
    const roles = await conversation.external(() => prisma.role.findMany({ orderBy: { name: "asc" } }));
    const picked = await pickOne(conversation, ctx, {
      prompt: "Выберите роль:", items: roles.map(({ id, name }) => ({ id, label: name })),
    });
    if (!picked) return;
    targetRoleId = picked.id;
  } else if (target === "USER") {
    const users = await conversation.external(() =>
      prisma.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }));
    const picked = await pickOne(conversation, ctx, {
      prompt: "Выберите сотрудника:", items: users.map(({ id, name }) => ({ id, label: name })),
    });
    if (!picked) return;
    targetUserId = picked.id;
  }

  const required = await askYesNo("Обязательный вопрос?");
  if (!required) return;
  const remind = await askYesNo("Напоминать, пока не ответит?");
  if (!remind) return;
  const include = await askYesNo("Включать в сводные отчёты?");
  if (!include) return;

  await conversation.external(() =>
    prisma.question.create({
      data: {
        text,
        type: type as QuestionType,
        options,
        scheduleType: schedule === "EXACT_TIME" ? "EXACT_TIME" : "RECURRING",
        exactTime: schedule === "EXACT_TIME" ? new Date() : null,
        ...recurrence,
        targetRoleId,
        targetUserId,
        isRequired: required === "yes",
        remindUntilAnswered: remind === "yes",
        includeInReport: include === "yes",
      },
    }));

  await ctx.reply("✅ Вопрос создан и будет отправлен по расписанию.");
}
