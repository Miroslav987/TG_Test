"use client";
import { useState } from "react";
import { Crown, Search } from "lucide-react";
import type { PersonOption } from "../lib/people";
import Hint from "./Hint";

/** С таким числом людей поиск уже полезен, а меньше видно и так. */
const SEARCH_FROM = 7;

/**
 * Выбор сразу нескольких людей: галочки, поиск по имени и роли, «Выбрать всех».
 * Отмеченные уходят в форму полями `name`, руководители — полями `managerIds`.
 */
export default function PeoplePicker({ label, hint, name, people, defaultSelected = [], defaultManagers, onChange, emptyText }: {
  label: string;
  hint?: React.ReactNode;
  name: string;
  people: PersonOption[];
  defaultSelected?: string[];
  /** Если передано, рядом с отмеченными можно указать, кто из них руководит. */
  defaultManagers?: string[];
  onChange?: (selected: string[]) => void;
  emptyText: string;
}) {
  // Уже выбранные стоят первыми. Пока список открыт, порядок не меняется
  const [ordered] = useState(() => people.toSorted((a, b) => Number(defaultSelected.includes(b.id)) - Number(defaultSelected.includes(a.id))));
  const [selected, setSelected] = useState(() => new Set(defaultSelected));
  const [query, setQuery] = useState("");

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const isFound = (person: PersonOption) => {
    const text = [person.name, ...person.roles].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const found = ordered.filter(isFound);
  const isAllFound = found.length > 0 && found.every(({ id }) => selected.has(id));

  function change(ids: string[], isSelected: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (isSelected) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
    onChange?.([...next]);
  }

  return (
    <fieldset className="min-w-0">
      <legend className="float-left mr-1.5 mb-1.5 font-medium">{label}</legend>
      {hint && <Hint about={label}>{hint}</Hint>}
      <div className="clear-both rounded-lg border border-line-strong overflow-hidden">
        {ordered.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 border-b bg-sunken">
            {ordered.length >= SEARCH_FROM && (
              <div className="relative grow basis-48">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  // Enter в поиске не должен отправлять всю форму
                  onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                  placeholder="Имя или роль"
                  aria-label={`${label}: поиск`}
                  className="field pl-8.5"
                />
              </div>
            )}
            <span className="text-muted" aria-live="polite">Выбрано: {selected.size}</span>
            <button
              type="button"
              disabled={found.length === 0}
              onClick={() => change(found.map(({ id }) => id), !isAllFound)}
              className="ml-auto py-1 font-medium text-brand hover:underline underline-offset-2 disabled:text-muted disabled:no-underline"
            >
              {isAllFound ? "Снять выбор" : words.length > 0 ? "Выбрать найденных" : "Выбрать всех"}
            </button>
          </div>
        )}
        <ul className="max-h-72 overflow-y-auto divide-y">
          {ordered.map((person) => (
            // Скрытые поиском остаются в форме, иначе их отметки потерялись бы
            <li key={person.id} hidden={!isFound(person)}>
              <div className="flex items-center gap-3 pr-3 hover:bg-sunken">
                <label className="grow min-w-0 flex items-center gap-3 pl-3 py-2.5">
                  <input
                    type="checkbox"
                    name={name}
                    value={person.id}
                    checked={selected.has(person.id)}
                    onChange={(e) => change([person.id], e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block break-words">{person.name}</span>
                    <PersonNote person={person} />
                  </span>
                </label>
                {defaultManagers && selected.has(person.id) && (
                  <label className="shrink-0 flex items-center gap-2 py-2.5 text-muted has-checked:text-brand-strong has-checked:font-medium">
                    <input type="checkbox" name="managerIds" value={person.id} defaultChecked={defaultManagers.includes(person.id)} aria-label={`${person.name} руководит проектом`} />
                    <Crown className="size-4" />Руководит
                  </label>
                )}
              </div>
            </li>
          ))}
          {found.length === 0 && <li className="px-3 py-4 text-muted">{ordered.length === 0 ? emptyText : "Никого не нашлось."}</li>}
        </ul>
      </div>
    </fieldset>
  );
}

function PersonNote({ person: { roles, awayUntil, isActive } }: { person: PersonOption }) {
  const notes = [...roles, ...(awayUntil ? [`отсутствует до ${awayUntil}`] : []), ...(isActive ? [] : ["доступ отключён"])];
  return notes.length > 0 && <span className="block text-xs text-muted">{notes.join(" · ")}</span>;
}
