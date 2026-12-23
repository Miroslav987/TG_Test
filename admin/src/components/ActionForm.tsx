"use client";
import { createContext, useContext, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { showToast } from "../lib/toast";

/** Серверное действие. Возвращает текст ошибки, если выполнить его не удалось. */
export type FormAction = (formData: FormData) => Promise<string | void>;

const PendingContext = createContext(false);

const UNEXPECTED = "Не удалось сохранить. Проверь связь и попробуй ещё раз.";

/**
 * Форма для серверного действия: пока оно идёт, блокирует кнопку, потом сообщает результат.
 * Внутри окна закрывает его при успехе, а при ошибке оставляет введённое на месте.
 */
export default function ActionForm({ action, success, keepOpen = false, resetOnSuccess = false, className, children }: {
  action: FormAction;
  success?: string;
  /** Не закрывать окно, в котором лежит форма. */
  keepOpen?: boolean;
  /** Очистить поля, чтобы сразу добавить ещё одну запись. */
  resetOnSuccess?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    // Без этого React после отправки сбросил бы поля, даже если действие не удалось
    e.preventDefault();
    if (isPending) return;
    const form = e.currentTarget;
    const dialog = form.closest("dialog");
    const formData = new FormData(form);
    setError(null);
    startTransition(async () => {
      let problem: string | void;
      try {
        problem = await action(formData);
      } catch (cause) {
        // Переход на другую страницу Next передаёт исключением
        unstable_rethrow(cause);
        console.error(cause);
        problem = UNEXPECTED;
      }
      if (problem) {
        // Сообщение внизу экрана окажется под открытым окном, поэтому там пишем в самой форме
        if (dialog) setError(problem);
        else showToast(problem, true);
        return;
      }
      if (resetOnSuccess) form.reset();
      if (!keepOpen) dialog?.close();
      if (success) showToast(success);
    });
  }

  return (
    // action срабатывает, если форму отправили раньше, чем загрузился скрипт
    <form action={action as (formData: FormData) => Promise<void>} onSubmit={submit} className={className} aria-busy={isPending}>
      <PendingContext value={isPending}>{children}</PendingContext>
      {error && <p role="alert" className="mt-3 p-3 rounded-lg bg-blocked-soft text-blocked-ink">{error}</p>}
    </form>
  );
}

export function SubmitButton({ children, icon, pendingLabel, className = "btn btn-primary", ...rest }: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  /** Текст на время долгого действия. */
  pendingLabel?: string;
  className?: string;
} & Pick<React.ComponentProps<"button">, "disabled" | "aria-label">) {
  const isPending = useContext(PendingContext);
  return (
    <button type="submit" {...rest} disabled={isPending || rest.disabled} className={className}>
      {isPending ? <LoaderCircle className="animate-spin" /> : icon}
      {isPending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
