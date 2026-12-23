"use client";
import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { TOAST_EVENT, type ToastMessage } from "../lib/toast";

const SHOW_MS = 4000;
/** Ошибку нужно успеть прочитать. */
const SHOW_ERROR_MS = 8000;

export default function Toaster() {
  const [message, setMessage] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const show = (e: Event) => setMessage((e as CustomEvent<ToastMessage>).detail);
    window.addEventListener(TOAST_EVENT, show);
    return () => window.removeEventListener(TOAST_EVENT, show);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.isError ? SHOW_ERROR_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div role="status" className="fixed z-50 inset-x-4 bottom-24 lg:bottom-6 flex justify-center pointer-events-none">
      {message && (
        <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium text-white shadow-xl ${message.isError ? "bg-blocked-ink" : "bg-nav"}`}>
          {message.isError ? <CircleAlert className="size-5 shrink-0" /> : <CircleCheck className="size-5 shrink-0" />}
          {message.text}
        </div>
      )}
    </div>
  );
}
