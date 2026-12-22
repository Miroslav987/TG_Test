import { InlineKeyboard } from "grammy";
import type { DialogContext, MyConversation } from "../context";
import { MAX_MESSAGE_LENGTH, truncate } from "./text";

// Общие шаги диалогов. Правила, которые они гарантируют:
//  - бот никогда не молчит: на неподходящее действие отвечает подсказкой;
//  - кнопка принимается только из того сообщения, которое сейчас ждёт ответа,
//    поэтому нажатие в старом сообщении не сойдёт за выбор.
// Команды и кнопки меню сюда не доходят: диалог прерывается раньше, в bot.ts.

const CANCEL = "cancel_flow";
const PAGE_SIZE = 8;
const MAX_LABEL_LENGTH = 60;

const EXPECT_BUTTON = "Сначала выбери вариант кнопкой выше 👆 или отправь /menu, чтобы отменить.";
const EXPECT_TEXT = "Жду ответ текстом. Чтобы отменить, отправь /menu.";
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

/** Ждёт непустой текст не длиннее лимита. */
export async function waitForText(conversation: MyConversation, ctx: DialogContext, maxLength: number): Promise<string> {
  while (true) {
    const response = await conversation.waitUntil(hasText, { otherwise: explainWith(EXPECT_TEXT) });
    const text = response.message!.text!.trim();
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
 * при `cancelable: false` кнопки отмены нет.
 */
export async function pickOne(
  conversation: MyConversation,
  ctx: DialogContext,
  options: { prompt: string; items: PickItem[]; extra?: PickItem[]; cancelable?: boolean },
): Promise<PickItem | null> {
  const { prompt, items, extra = [], cancelable = true } = options;
  let page = 0;

  const buildKeyboard = () => {
    const keyboard = addPage(new InlineKeyboard(), items, page);
    extra.forEach((item, index) => keyboard.text(item.label, `extra_${index}`).row());
    return cancelable ? keyboard.text("❌ Отмена", CANCEL) : keyboard;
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

/** Выбор нескольких вариантов с галочками. Возвращает null, если выбор отменён. */
export async function pickMany(
  conversation: MyConversation,
  ctx: DialogContext,
  options: { prompt: string; items: PickItem[]; doneLabel: string },
): Promise<PickItem[] | null> {
  const { prompt, items, doneLabel } = options;
  const selected = new Set<PickItem>();
  let page = 0;

  const buildKeyboard = () =>
    addPage(new InlineKeyboard(), items, page, (item) => `${selected.has(item) ? "✅ " : ""}${item.label}`)
      .text(doneLabel, "submit").row()
      .text("❌ Отмена", CANCEL);

  const message = await ctx.reply(prompt, { reply_markup: buildKeyboard() });

  while (true) {
    const [kind, index] = (await waitForButton(conversation, message.message_id)).split("_");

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
