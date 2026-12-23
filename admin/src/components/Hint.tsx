"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

const WIDTH = 288;
const GAP = 8;

/** Знак вопроса с пояснением: открывается наведением, нажатием или с клавиатуры. Внутрь `<label>` не ставить. */
export default function Hint({ about, children }: { about: string; children: React.ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  /** Открыто нажатием: не закрывать, когда мышь уйдёт. */
  const isPinned = useRef(false);
  const [isOpen, setIsOpen] = useState(false);

  const close = () => { isPinned.current = false; setIsOpen(false); };

  useLayoutEffect(() => {
    const [anchor, element] = [button.current, bubble.current];
    if (!isOpen || !anchor || !element) return;
    // Верхний слой браузера: подсказку не обрежут ни таблица с прокруткой, ни окно
    element.showPopover?.();
    const rect = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = element;
    const left = Math.min(Math.max(GAP, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - GAP);
    const fitsBelow = rect.bottom + GAP + height < window.innerHeight;
    element.style.left = `${left}px`;
    element.style.top = `${fitsBelow ? rect.bottom + GAP : Math.max(GAP, rect.top - GAP - height)}px`;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (e: Event) => { if (!button.current?.contains(e.target as Node)) close(); };
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("pointerdown", closeOutside);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("pointerdown", closeOutside);
    };
  }, [isOpen]);

  return (
    <span className="inline-flex align-middle">
      <button
        ref={button}
        type="button"
        aria-label={`Что такое «${about}»?`}
        aria-expanded={isOpen}
        aria-describedby={isOpen ? id : undefined}
        onClick={() => {
          if (isPinned.current) return close();
          isPinned.current = true;
          setIsOpen(true);
        }}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setIsOpen(true); }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse" && !isPinned.current) setIsOpen(false); }}
        onBlur={close}
        // Escape закрывает только подсказку, а не окно под ней
        onKeyDown={(e) => { if (e.key === "Escape" && isOpen) { e.preventDefault(); close(); } }}
        className="relative grid place-items-center size-5 rounded-full border border-line-strong bg-surface text-muted text-xs font-semibold leading-none hover:border-brand hover:text-brand aria-expanded:bg-brand aria-expanded:border-brand aria-expanded:text-white after:absolute after:-inset-2"
      >
        ?
      </button>
      {isOpen && (
        <span
          ref={bubble}
          id={id}
          role="tooltip"
          popover="manual"
          style={{ width: `min(${WIDTH}px, calc(100vw - ${GAP * 2}px))` }}
          className="fixed inset-auto m-0 z-50 block p-3 rounded-lg bg-nav text-white text-sm font-normal normal-case leading-snug text-left whitespace-normal shadow-xl pointer-events-none"
        >
          {children}
        </span>
      )}
    </span>
  );
}
