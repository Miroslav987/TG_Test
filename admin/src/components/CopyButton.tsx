"use client";
import { Copy } from "lucide-react";
import { showToast } from "../lib/toast";

export default function CopyButton({ text, label, success }: { text: string; label: string; success: string }) {
  return (
    <button
      type="button"
      className="btn btn-small btn-primary"
      onClick={() => navigator.clipboard.writeText(text)
        .then(() => showToast(success), () => showToast("Не удалось скопировать. Выдели ссылку и скопируй вручную.", true))}
    >
      <Copy />{label}
    </button>
  );
}
