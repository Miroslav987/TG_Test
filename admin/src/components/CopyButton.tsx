"use client";
import { Copy } from "lucide-react";
import { showToast } from "../lib/toast";

export default function CopyButton({ text, label, success, className = "btn btn-small btn-primary" }: {
  text: string; label: string; success: string; className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => navigator.clipboard.writeText(text)
        .then(() => showToast(success), () => showToast("Не удалось скопировать. Выдели текст и скопируй вручную.", true))}
    >
      <Copy />{label}
    </button>
  );
}
