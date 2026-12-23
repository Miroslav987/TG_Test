import { createHmac, timingSafeEqual } from "node:crypto";

// Mini App: тот же сайт, открытый внутри Telegram. Вход происходит на странице /app

/** Сколько действуют данные запуска. Столько же действует и вход через виджет на сайте. */
const MAX_AGE_SECONDS = 24 * 60 * 60;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export interface WebAppButton {
  text: string;
  web_app: { url: string };
}

/** Адрес Mini App с нужной страницей. Telegram принимает только HTTPS, иначе null. */
export function webAppUrl(path = "/my-tasks"): string | null {
  const base = process.env.APP_URL;
  if (!base?.startsWith("https://")) return null;
  const url = new URL("/app", base);
  url.searchParams.set("to", path);
  return url.toString();
}

/** Ряд с одной кнопкой для клавиатуры или пустой список, если Mini App не настроен. */
export function webAppRow(text: string, path: string): WebAppButton[][] {
  const url = webAppUrl(path);
  return url ? [[{ text, web_app: { url } }]] : [];
}

/**
 * Проверяет подпись данных запуска Mini App и возвращает Telegram ID человека.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyWebAppInitData(initData: string, botToken: string, now = new Date()): bigint | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  params.delete("hash");

  const checkString = [...params].map(([key, value]) => `${key}=${value}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(checkString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const age = now.getTime() / 1000 - Number(params.get("auth_date"));
  if (!(age <= MAX_AGE_SECONDS && age >= -MAX_CLOCK_SKEW_SECONDS)) return null;

  try {
    const { id } = JSON.parse(params.get("user") ?? "{}");
    return Number.isSafeInteger(id) ? BigInt(id) : null;
  } catch {
    return null;
  }
}
