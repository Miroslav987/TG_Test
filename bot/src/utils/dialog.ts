import { InlineKeyboard } from "grammy";
import { shiftDateStr } from "@standup/shared";
import type { DialogContext, MyConversation } from "../context";
import { describeDate, parseDeadline } from "./deadline";
import { MAX_MESSAGE_LENGTH, truncate } from "./text";
import { transcribeVoice } from "./voice";

// Общие шаги диалогов. Правила, которые они гарантируют:
//  - бот никогда не молчит: на неподходящее действие отвечает подсказкой;
//  - кнопка принимается только из того сообщения, которое сейчас ждёт ответа,
//    поэтому нажатие в старом сообщении не сойдёт за выбор.
// Команды и кнопки меню сюда не доходят: диалог прерывается раньше, в bot.ts.

const CANCEL = "cancel_flow";
const PAGE_SIZE = 8;
const MAX_LABEL_LENGTH = 60;

const EXPECT_BUTTON = "Сначала выбери вариант кнопкой выше 👆 или отправь /menu, чтобы отменить.";
const EXPECT_TEXT = "Жду ответ текстом или голосовым. Чтобы отменить, отправь /menu.";
const STALE_BUTTON = "Эта кнопка сейчас неактивна.";

const isButtonOf = (ctx: DialogContext, messageId: number) =>
  ctx.callbackQuery?.data !== undefined && ctx.callbackQuery.message?.message_id === messageId;

const hasText = (ctx: DialogContext) => Boolean(ctx.message?.text?.trim());

export function explainWith(hint: string) {
  return async (ctx: DialogContext) => {
    if (ctx.callbackQuery) await ctx.answerCallbackQuery(STALE_BUTTON).catch(() => {});
    else if (ctx.message) await ctx.reply(hint).catch(() => {});
  };
}

export async function deleteMessage(ctx: DialogContext, messageId: number): Promise<void> {
  await ctx.api.deleteMessage(ctx.chat!.id, messageId).catch(() => {});
}

/** Ждёт нажатия любой кнопки под указанным сообщением и возвращает её данные. */
export async function waitForButton(conversation: MyConversation, messageId: number): Promise<string> {
  const response = await conversation.waitUntil((ctx) => isButtonOf(ctx, messageId), {
    otherwise: explainWith(EXPECT_BUTTON),
  });
  await response.answerCallbackQuery().catch(() => {});
  return response.callbackQuery!.data!;
}

/** Задаёт вопрос с кнопками, убирает его после ответа и возвращает данные кнопки. */
export async function askButtons(
  conversation: MyConversation,
  ctx: DialogContext,
  text: string,
  keyboard: InlineKeyboard,
): Promise<string> {
  const message = await ctx.reply(truncate(text, MAX_MESSAGE_LENGTH), { reply_markup: keyboard });
  const data = await waitForButton(conversation, message.message_id);
  await deleteMessage(ctx, message.message_id);
  return data;
}

/** Подтверждение. При отказе сам отвечает «Отменено». */
export async function confirm(
  conversation: MyConversation,
  ctx: DialogContext,
  text: string,
  yesLabel = "✅ Да",
): Promise<boolean> {
  const keyboard = new InlineKeyboard().text(yesLabel, "yes").text("❌ Отмена", CANCEL);
  const agreed = (await askButtons(conversation, ctx, text, keyboard)) === "yes";
  if (!agreed) await ctx.reply("❌ Отменено.");
  return agreed;
}

const hasTextOrVoice = (ctx: DialogContext) => hasText(ctx) || Boolean(ctx.message?.voice);

/**
 * Текст сообщения или расшифровка голосового. Расшифровку показывает человеку.
 * Возвращает null, если разобрать голосовое не вышло: об этом уже сказано.
 */
export async function readTextOrVoice(
  conversation: MyConversation,
  ctx: DialogContext,
  response: DialogContext,
): Promise<string | null> {
  if (!response.message?.voice) return response.message?.text?.trim() ?? "";

  const waitMessage = await ctx.reply("⏳ Расшифровываю аудио...");
  let transcript: string | null = null;
  try {
    const file = await response.getFile();
    transcript = await conversation.external(() => transcribeVoice(file.file_path));
  } catch (error) {
    await conversation.error("Ошибка расшифровки голосового:", error);
  }
  await deleteMessage(ctx, waitMessage.message_id);
  await ctx.reply(transcript === null
    ? "Не смог расшифровать аудио. Попробуй ещё раз или напиши текстом."
    : `🎤 Понял: «${truncate(transcript, 3900)}»`);
  return transcript;
}

/** Ждёт непустой текст или голосовое не длиннее лимита. */
export async function waitForText(conversation: MyConversation, ctx: DialogContext, maxLength: number): Promise<string> {
  while (true) {
    const response = await conversation.waitUntil(hasTextOrVoice, { otherwise: explainWith(EXPECT_TEXT) });
    const text = await readTextOrVoice(conversation, ctx, response);
    if (!text) continue;
    if (text.length <= maxLength) return text;
    await ctx.reply(`Слишком длинно: ${text.length} символов, а можно до ${maxLength}. Напиши короче:`);
  }
}

export interface PickItem {
  id: string;
  label: string;
}

function addPage(
  keyboard: InlineKeyboard,
  items: PickItem[],
  page: number,
  label: (item: PickItem) => string = (item) => item.label,
) {
  const start = page * PAGE_SIZE;
  items.slice(start, start + PAGE_SIZE).forEach((item, offset) => {
    keyboard.text(truncate(label(item), MAX_LABEL_LENGTH), `pick_${start + offset}`).row();
  });
  if (page > 0) keyboard.text("⬅️ Назад", `page_${page - 1}`);
  if (start + PAGE_SIZE < items.length) keyboard.text("Вперёд ➡️", `page_${page + 1}`);
  return keyboard.row();
}

/**
 * Выбор одного варианта кнопкой или вводом части названия, с постраничностью.
 * `extra` показываются на каждой странице. Возвращает null, если выбор отменён;
 * `cancelLabel` меняет подпись кнопки отмены.
 */
export async function pickOne(
  conversation: MyConversation,
  ctx: DialogContext,
  options: { prompt: string; items: PickItem[]; extra?: PickItem[]; cancelLabel?: string },
): Promise<PickItem | null> {
  const { prompt, items, extra = [], cancelLabel = "❌ Отмена" } = options;
  let page = 0;

  const buildKeyboard = () => {
    const keyboard = addPage(new InlineKeyboard(), items, page);
    extra.forEach((item, index) => keyboard.text(item.label, `extra_${index}`).row());
    return keyboard.text(cancelLabel, CANCEL);
  };

  while (true) {
    const message = await ctx.reply(prompt, { reply_markup: buildKeyboard() });

    while (true) {
      const response = await conversation.waitUntil(
        (c) => isButtonOf(c, message.message_id) || hasText(c),
        { otherwise: explainWith(EXPECT_BUTTON) },
      );

      if (response.message) {
        await deleteMessage(ctx, message.message_id);
        const query = response.message.text!.trim().toLowerCase();
        const exact = items.filter((item) => item.label.toLowerCase() === query);
        const matches = exact.length > 0 ? exact : items.filter((item) => item.label.toLowerCase().includes(query));
        if (matches.length === 1) return matches[0];
        await ctx.reply(matches.length === 0
          ? "Не нашёл такого варианта. Выбери кнопкой:"
          : "Подходит несколько вариантов. Выбери кнопкой:");
        break;
      }

      await response.answerCallbackQuery().catch(() => {});
      const [kind, index] = response.callbackQuery!.data!.split("_");
      if (kind === "page") {
        page = Number(index);
        await ctx.api
          .editMessageReplyMarkup(ctx.chat!.id, message.message_id, { reply_markup: buildKeyboard() })
          .catch(() => {});
        continue;
      }

      await deleteMessage(ctx, message.message_id);
      if (kind === "pick") return items[Number(index)];
      if (kind === "extra") return extra[Number(index)];
      await ctx.reply("❌ Отменено.");
      return null;
    }
  }
}

/**
 * Выбор нескольких вариантов с галочками. Возвращает null, если выбор отменён.
 * С `onText` человек может дописать свой вариант текстом или голосом: он попадает
 * в список уже отмеченным. Если `onText` вернул null, список не меняется.
 */
export async function pickMany(
  conversation: MyConversation,
  ctx: DialogContext,
  options: {
    prompt: string;
    items: PickItem[];
    doneLabel: string;
    onText?: (text: string) => Promise<PickItem | null>;
  },
): Promise<PickItem[] | null> {
  const { prompt, doneLabel, onText } = options;
  const items = [...options.items];
  const selected = new Set<PickItem>();
  let page = 0;

  const buildKeyboard = () =>
    addPage(new InlineKeyboard(), items, page, (item) => `${selected.has(item) ? "✅ " : ""}${item.label}`)
      .text(doneLabel, "submit").row()
      .text("❌ Отмена", CANCEL);

  let message = await ctx.reply(prompt, { reply_markup: buildKeyboard() });

  while (true) {
    const response = await conversation.waitUntil(
      (c) => isButtonOf(c, message.message_id) || (onText !== undefined && hasTextOrVoice(c)),
      { otherwise: explainWith(EXPECT_BUTTON) },
    );

    if (response.message) {
      await deleteMessage(ctx, message.message_id);
      const text = await readTextOrVoice(conversation, ctx, response);
      const added = text ? await onText!(text) : null;
      if (added) {
        items.push(added);
        selected.add(added);
        page = Math.floor((items.length - 1) / PAGE_SIZE);
      }
      message = await ctx.reply(prompt, { reply_markup: buildKeyboard() });
      continue;
    }

    await response.answerCallbackQuery().catch(() => {});
    const [kind, index] = response.callbackQuery!.data!.split("_");

    if (kind === "submit") {
      await deleteMessage(ctx, message.message_id);
      return items.filter((item) => selected.has(item));
    }
    if (kind === "pick") {
      const item = items[Number(index)];
      if (!selected.delete(item)) selected.add(item);
    } else if (kind === "page") {
      page = Number(index);
    } else {
      await deleteMessage(ctx, message.message_id);
      await ctx.reply("❌ Отменено.");
      return null;
    }

    await ctx.api
      .editMessageReplyMarkup(ctx.chat!.id, message.message_id, { reply_markup: buildKeyboard() })
      .catch(() => {});
  }
}

const NO_PROJECT: PickItem = { id: "", label: "🙋 Без проекта (личная задача)" };

/** Выбор проекта. `null` означает отмену, `{ id: null }` означает личную задачу. */
export async function pickProject(
  conversation: MyConversation,
  ctx: DialogContext,
  prompt: string,
  projects: { id: string; name: string }[],
): Promise<{ id: string | null; name: string } | null> {
  const picked = await pickOne(conversation, ctx, {
    prompt,
    items: projects.map(({ id, name }) => ({ id, label: name })),
    extra: [NO_PROJECT],
  });
  if (!picked) return null;
  return picked === NO_PROJECT ? { id: null, name: "личная" } : { id: picked.id, name: picked.label };
}

/**
 * Спрашивает срок кнопкой или текстом. Возвращает дату `yyyy-MM-dd`, null — без срока,
 * undefined — человек отменил действие.
 */
export async function askDeadline(
  conversation: MyConversation,
  ctx: DialogContext,
  prompt: string,
  today: string,
): Promise<string | null | undefined> {
  // В данных кнопок с числом лежит сдвиг в днях от сегодняшней даты
  const buildKeyboard = () => new InlineKeyboard()
    .text("Сегодня", "days_0").text("Завтра", "days_1").text("Через неделю", "days_7").row()
    .text("Без срока", "none").text("❌ Отмена", CANCEL);

  while (true) {
    const message = await ctx.reply(`${prompt}\nВыбери кнопкой или напиши, например «до пятницы» или «25.12».`, {
      reply_markup: buildKeyboard(),
    });
    const response = await conversation.waitUntil(
      (c) => isButtonOf(c, message.message_id) || hasTextOrVoice(c),
      { otherwise: explainWith(EXPECT_BUTTON) },
    );
    await deleteMessage(ctx, message.message_id);

    if (response.callbackQuery) {
      await response.answerCallbackQuery().catch(() => {});
      const data = response.callbackQuery.data!;
      if (data === "none") return null;
      if (data === CANCEL) {
        await ctx.reply("❌ Отменено.");
        return undefined;
      }
      return shiftDateStr(today, Number(data.split("_")[1]));
    }

    const text = await readTextOrVoice(conversation, ctx, response);
    if (!text) continue;
    const parsed = await conversation.external(async () => {
      try {
        return await parseDeadline(text, today);
      } catch (error) {
        console.warn("Не удалось разобрать срок:", error);
        return { ok: false, reason: "UNCLEAR" } as const;
      }
    });
    if (parsed.ok) {
      await ctx.reply(`📅 Срок: ${describeDate(parsed.date)}`);
      return parsed.date;
    }
    await ctx.reply(parsed.reason === "PAST" ? "Эта дата уже прошла." : "Не разобрал дату.");
  }
}

/** Выбор коллеги с пометкой, если он сегодня отсутствует. */
export async function pickColleague(
  conversation: MyConversation,
  ctx: DialogContext,
  options: { prompt: string; people: { id: string; name: string; awayUntil: string | null }[]; extra?: PickItem[] },
): Promise<PickItem | null> {
  const picked = await pickOne(conversation, ctx, {
    prompt: options.prompt,
    items: options.people.map(({ id, name, awayUntil }) => ({ id, label: awayUntil ? `${name} (🏖 до ${awayUntil})` : name })),
    extra: options.extra,
  });
  const person = options.people.find(({ id }) => id === picked?.id);
  return person ? { id: person.id, label: person.name } : picked;
}
