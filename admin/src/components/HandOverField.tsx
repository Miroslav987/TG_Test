"use client";
import { KEEP_TASKS, UNASSIGN_TASKS } from "../lib/form";
import type { PersonOption } from "../lib/people";
import { PersonOptions } from "./PersonOptions";
import { Field } from "./ui";

/** Что сделать с открытыми задачами тех, кто уходит. Решение обязательно: иначе задачи тихо зависнут. */
export default function HandOverField({ id, count, people, exceptId, note }: {
  id: string;
  count: number;
  /** Кому можно передать. */
  people: PersonOption[];
  /** Тот, кто уходит: ему передавать нечего. */
  exceptId?: string;
  note?: string;
}) {
  const heirs = people.filter(({ id }) => id !== exceptId);
  return (
    <div className="p-4 rounded-lg bg-warn-soft">
      <Field label={`Остались открытые задачи: ${count}. Что с ними сделать?`} htmlFor={id} note={note}>
        <select id={id} name="handOver" required defaultValue="" className="field">
          <option value="" disabled>Выбери вариант</option>
          <option value={UNASSIGN_TASKS}>Снять исполнителя, назначить позже</option>
          <option value={KEEP_TASKS}>Оставить как есть</option>
          {heirs.length > 0 && <optgroup label="Передать сотруднику"><PersonOptions people={heirs} /></optgroup>}
        </select>
      </Field>
    </div>
  );
}
