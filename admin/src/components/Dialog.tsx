"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/** Окно поверх страницы, на телефоне выезжает снизу. Содержимое живёт, только пока окно открыто. */
export function Dialog({ title, description, onClose, children }: {
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const isChanged = useRef(false);
  return createPortal(
    <dialog
      ref={(element) => { if (element && !element.open) element.showModal(); }}
      onClose={onClose}
      onInput={() => { isChanged.current = true; }}
      // Нажатие мимо окна закрывает его, если в нём ещё ничего не ввели
      onMouseDown={(e) => { if (e.target === e.currentTarget && !isChanged.current) e.currentTarget.close(); }}
      aria-label={title}
      className="m-auto w-full max-w-xl max-h-[90dvh] rounded-2xl bg-surface text-ink text-sm shadow-2xl max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-semibold leading-snug">{title}</h2>
            {description && <p className="text-muted mt-1">{description}</p>}
          </div>
          <button
            type="button"
            onClick={(e) => e.currentTarget.closest("dialog")?.close()}
            aria-label="Закрыть"
            className="grid place-items-center size-10 -m-2 rounded-lg text-muted hover:bg-canvas hover:text-ink"
          >
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

/** Кнопка, которая открывает окно. Нельзя ставить внутрь формы: события окна дойдут и до неё. */
export default function DialogButton({ label, icon, className = "btn btn-secondary", title, description, children }: {
  label: string;
  icon?: React.ReactNode;
  className?: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setIsOpen(true)}>{icon}{label}</button>
      {isOpen && <Dialog title={title} description={description} onClose={() => setIsOpen(false)}>{children}</Dialog>}
    </>
  );
}
