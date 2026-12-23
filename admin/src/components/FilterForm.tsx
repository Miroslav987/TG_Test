"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

/** Форма выбора: сразу после изменения записывает поля в адрес страницы, кнопка «Показать» не нужна. */
export default function FilterForm({ path, className, children }: { path: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <form
      action={path}
      className={className}
      aria-busy={isPending}
      onSubmit={(e) => e.preventDefault()}
      onChange={(e) => {
        const form = e.currentTarget;
        // Дату вводят по частям: пока она неполная, ждём
        if (!form.checkValidity()) return;
        const query = new URLSearchParams([...new FormData(form)].filter(([, value]) => value) as [string, string][]);
        startTransition(() => router.replace(`${path}?${query}`, { scroll: false }));
      }}
    >
      {children}
      {isPending && <LoaderCircle aria-label="Загрузка" className="size-5 my-2.5 text-brand animate-spin" />}
    </form>
  );
}
