"use client";
import { useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";

const ERRORS: Record<string, string> = {
  denied: "Твой Telegram не привязан к сотруднику или доступ отключён. Обратись к администратору.",
  invalid: "Telegram не подтвердил вход. Попробуй ещё раз.",
  config: "Вход не настроен на сервере. Сообщи администратору.",
};

function LoginContent() {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchParams = useSearchParams();
  const error = searchParams.get("error");

  useEffect(() => {
    if (!containerRef.current || containerRef.current.children.length > 0) return;

    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", process.env.NEXT_PUBLIC_BOT_USERNAME || "");
    script.setAttribute("data-size", "large");
    script.setAttribute("data-auth-url", "/api/auth/telegram");
    script.setAttribute("data-request-access", "write");
    script.async = true;

    containerRef.current.appendChild(script);
  }, []);

  return (
    <div className="card max-w-md w-full p-8 text-center">
      <div className="text-lg font-semibold tracking-tight text-brand mb-6">Standup</div>
      <h1 className="text-2xl font-semibold mb-2">Вход через Telegram</h1>
      <p className="text-muted mb-6">Нажми кнопку и подтверди вход в Telegram. Пароль не нужен.</p>

      {error && (
        <p role="alert" className="mb-6 p-3 rounded-lg bg-blocked-soft text-blocked-ink text-sm">{ERRORS[error] ?? ERRORS.invalid}</p>
      )}

      <div className="flex justify-center min-h-[40px]" ref={containerRef} />

      <div className="mt-8 pt-5 border-t text-sm text-muted text-left space-y-2">
        <p><b className="font-medium text-ink">Впервые здесь?</b> Сначала открой ссылку-приглашение от администратора: она свяжет твой Telegram с профилем.</p>
        <p><b className="font-medium text-ink">Открываешь внутри Telegram?</b> Закрой это окно и открой приложение из бота заново.</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-8">
      <Suspense fallback={<p className="text-muted">Загрузка…</p>}>
        <LoginContent />
      </Suspense>
    </div>
  );
}
