"use client";
import { useState } from "react";
import { Search } from "lucide-react";

/** До такого числа строк список видно целиком и поиск не нужен. */
const SEARCH_FROM = 8;

/** Список с поиском: показывает строки, в `text` которых есть все введённые слова. */
export default function SearchList({ label, items, emptyText }: {
  label: string;
  items: { key: string; text: string; row: React.ReactNode }[];
  emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter(({ text }) => words.every((word) => text.toLowerCase().includes(word)));

  return (
    <>
      {items.length >= SEARCH_FROM && (
        <div className="relative max-w-sm mb-3">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted pointer-events-none" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={label} aria-label={label} className="field pl-8.5" />
        </div>
      )}
      <ul className="card divide-y">
        {found.map(({ key, row }) => <li key={key} className="p-4 sm:px-5">{row}</li>)}
        {found.length === 0 && <li className="p-6 text-center text-muted">{emptyText}</li>}
      </ul>
    </>
  );
}
