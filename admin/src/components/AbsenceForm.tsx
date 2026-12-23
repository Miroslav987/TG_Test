"use client";
import { useState } from "react";
import type { AbsenceDraft } from "@standup/shared";
import { createAbsence, updateAbsence } from "../actions/absences";
import type { PersonOption } from "../lib/people";
import ActionForm, { SubmitButton } from "./ActionForm";
import PeoplePicker from "./PeoplePicker";
import { Field } from "./ui";

/** Новое отсутствие или правка. Администратор отмечает сразу нескольких, например общий выходной. */
export default function AbsenceForm({ today, people, absence }: {
  /** Сегодняшняя дата `yyyy-MM-dd`. */
  today: string;
  /** Кого можно отметить. Без списка человек отмечает только себя. */
  people?: PersonOption[];
  absence?: AbsenceDraft & { id: string };
}) {
  const [start, setStart] = useState(absence?.startDate ?? today);
  const [end, setEnd] = useState(absence?.endDate ?? today);
  const [isPartial, setIsPartial] = useState(absence?.type === "PARTIAL_HOURS");
  const field = (name: string) => `${name}-${absence?.id ?? "new"}`;
  // Прошедшие дни отмечает только администратор. Начало уже идущего отсутствия можно оставить
  const min = people ? undefined : absence && absence.startDate < today ? absence.startDate : today;

  return (
    <ActionForm action={absence ? updateAbsence : createAbsence} success={absence ? "Отсутствие изменено" : "Отсутствие отмечено"} className="space-y-5">
      {absence && <input type="hidden" name="absenceId" value={absence.id} />}
      {people && !absence && <PeoplePicker label="Кого не будет" name="userIds" people={people} emptyText="Сотрудников пока нет." />}
      <div className="grid grid-cols-2 gap-4">
        <Field label="С какого дня" htmlFor={field("start")}>
          <input
            id={field("start")}
            type="date"
            name="startDate"
            value={start}
            min={min}
            required
            onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }}
            className="field"
          />
        </Field>
        <Field label="По какой день" htmlFor={field("end")} note="Включительно.">
          <input id={field("end")} type="date" name="endDate" value={end} min={start} required onChange={(e) => setEnd(e.target.value)} className="field" />
        </Field>
      </div>
      <div className="space-y-3">
        <label className="inline-flex items-center gap-2.5 py-1">
          <input type="checkbox" name="isPartial" checked={isPartial} onChange={(e) => setIsPartial(e.target.checked)} />Только часть дня
        </label>
        {isPartial && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Со скольки" htmlFor={field("from")}>
              <input id={field("from")} type="time" name="startTime" defaultValue={absence?.startTime ?? "14:00"} required className="field" />
            </Field>
            <Field label="До скольки" htmlFor={field("to")}>
              <input id={field("to")} type="time" name="endTime" defaultValue={absence?.endTime ?? "16:00"} required className="field" />
            </Field>
          </div>
        )}
      </div>
      <Field label="Причина" htmlFor={field("reason")} note="Необязательно. Её увидят только администраторы и сам сотрудник.">
        <input id={field("reason")} name="reason" defaultValue={absence?.reason ?? ""} maxLength={300} placeholder="Например: отпуск" className="field" />
      </Field>
      <SubmitButton>{absence ? "Сохранить" : "Отметить"}</SubmitButton>
    </ActionForm>
  );
}
