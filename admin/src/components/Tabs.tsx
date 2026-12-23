"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";

/** Переключатель из ссылок: выбранный вариант остаётся в адресе страницы. */
export default function Tabs({ label, items }: { label: string; items: { href: string; label: string; isActive: boolean }[] }) {
  const list = useRef<HTMLElement>(null);
  const active = items.findIndex(({ isActive }) => isActive);

  // На телефоне вкладки прокручиваются вбок: выбранная не должна прятаться за краем
  useEffect(() => {
    const [nav, tab] = [list.current, list.current?.children[active]];
    if (!nav || !tab) return;
    const [outer, inner] = [nav.getBoundingClientRect(), tab.getBoundingClientRect()];
    nav.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
  }, [active]);

  return (
    <nav ref={list} aria-label={label} className="inline-flex max-w-full overflow-x-auto gap-1 p-1 rounded-xl bg-[#e3e9e9] text-sm font-medium">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.isActive ? "page" : undefined}
          className={`shrink-0 px-2.5 sm:px-3.5 py-1.5 rounded-lg ${item.isActive ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"}`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
