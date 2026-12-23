"use client";
import { useEffect, useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";

const SDK_URL = "https://telegram.org/js/telegram-web-app.js";
const DEFAULT_PAGE = "/my-tasks";

const ERRORS: Record<string, string> = {
  denied: "Твой Telegram не привязан к сотруднику или доступ отключён. Обратись к администратору.",
  invalid: "Telegram не подтвердил вход. Закрой окно и открой приложение заново.",
  config: "Вход не настроен на сервере. Сообщи администратору.",
  outside: "Эта страница открывается только из бота в Telegram.",
  network: "Нет связи с сервером. Закрой окно и попробуй ещё раз.",
};

interface TelegramWebApp {
  initData: string;
  ready(): void;
  expand(): void;
}

function loadTelegram(): Promise<TelegramWebApp | undefined> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.onload = () => resolve((window as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

/** Страница из параметра `to`, но только на этом же сайте. */
function getTarget(): string {
  const { origin, search } = window.location;
  const target = new URLSearchParams(search).get("to") ?? DEFAULT_PAGE;
  const url = URL.canParse(target, origin) ? new URL(target, origin) : null;
  return url?.origin === origin ? url.pathname + url.search : DEFAULT_PAGE;
}

async function signIn(): Promise<string | null> {
  const telegram = await loadTelegram();
  if (!telegram?.initData) return "outside";
  telegram.ready();
  telegram.expand();
  const response = await fetch("/api/auth/webapp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initData: telegram.initData }),
  });
  return response.ok ? null : (await response.json()).error;
}

/** Точка входа Mini App: подтверждает личность и открывает нужную страницу. */
export default function WebAppPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    signIn().catch(() => "network").then((code) => {
      if (!isCurrent) return;
      if (code) setError(code);
      else window.location.replace(getTarget());
    });
    return () => { isCurrent = false; };
  }, []);

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-4 text-center text-muted px-6">
      {error
        ? <><CircleAlert className="size-8 text-blocked" /><p role="alert" className="max-w-sm">{ERRORS[error] ?? ERRORS.invalid}</p></>
        : <><LoaderCircle className="size-8 text-brand animate-spin" /><p>Открываю…</p></>}
    </div>
  );
}
