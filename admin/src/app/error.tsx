"use client";
import { useEffect } from "react";
import { CloudAlert } from "lucide-react";
import { EmptyState } from "../components/ui";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <EmptyState icon={CloudAlert} title="Страница не загрузилась">
      <p>Обычно помогает повторить. Если ошибка не проходит, сообщи администратору.</p>
      <button type="button" onClick={reset} className="btn btn-primary mt-5">Загрузить ещё раз</button>
    </EmptyState>
  );
}
