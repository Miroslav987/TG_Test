import { prisma } from "./client";
import type { WebAppButton } from "./webApp";

const SEND_TIMEOUT_MS = 15_000;

export type InlineButton = { text: string; callback_data: string } | WebAppButton;

/** Адрес Bot API. Переопределяется для собственного Bot API сервера и для тестов. */
export function getTelegramApiRoot(): string {
  return process.env.TELEGRAM_API_ROOT || "https://api.telegram.org";
}

/** Экранирует пользовательские данные для сообщений с `parse_mode: "HTML"`. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Отправляет сообщение в разметке HTML. Все подставляемые данные нужно пропускать
 * через `escapeHtml`. Не бросает ошибок: возвращает, доставлено ли сообщение.
 * Если человек заблокировал бота, запоминает это, чтобы больше ему не писать.
 */
export async function sendTelegramMessage(
  telegramId: bigint | string | number,
  html: string,
  keyboard?: InlineButton[][]
): Promise<boolean> {
  try {
    const response = await fetch(`${getTelegramApiRoot()}/bot${process.env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: telegramId.toString(),
        text: html,
        parse_mode: "HTML",
        ...(keyboard?.length ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.warn("Telegram API Warning:", await response.text());
    }
    if (response.status === 403) {
      await prisma.user.updateMany({ where: { telegramId: BigInt(telegramId), botBlockedAt: null }, data: { botBlockedAt: new Date() } });
    }
    return response.ok;
  } catch (error) {
    console.error("Failed to send Telegram message:", error);
    return false;
  }
}
