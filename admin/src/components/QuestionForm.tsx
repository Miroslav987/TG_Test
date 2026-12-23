"use client";
import { useState } from "react";
import type { Question, QuestionAudience } from "@standup/shared";
import { createQuestion, updateQuestion } from "../actions/questions";
import { toInputDateTime } from "../lib/format";
import type { PersonOption } from "../lib/people";
import { QUESTION_TYPES, WEEKLY_DAYS } from "../lib/questions";
import ActionForm, { SubmitButton } from "./ActionForm";
import PeoplePicker from "./PeoplePicker";
import { CheckField, Field } from "./ui";

type Option = { id: string; name: string };

/** Когда отправлять: в форме это один выбор, а на сервер уходит парой полей. */
type Schedule = "DAILY" | "WEEKLY" | "EXACT_TIME";

export type EditableQuestion = Pick<Question,
  "id" | "text" | "type" | "options" | "scheduleType" | "exactTime" | "recurrenceInterval" | "recurrenceTime" | "recurrenceDay" |
  "audience" | "remindUntilAnswered" | "includeInReport"
> & { targetRoles: { id: string }[]; targetUsers: { id: string }[] };

export default function QuestionForm({ roles, people, timezoneName, timezone, question, isCopy = false }: {
  roles: Option[];
  people: PersonOption[];
  timezone: string;
  /** Пояс компании словами. */
  timezoneName: string;
  question?: EditableQuestion;
  /** Создать новый вопрос по образцу `question`, а не изменить его. */
  isCopy?: boolean;
}) {
  const isNew = !question || isCopy;
  const [type, setType] = useState<string>(question?.type ?? "TEXT");
  const [schedule, setSchedule] = useState<Schedule>(
    question?.scheduleType === "EXACT_TIME" ? "EXACT_TIME" : question?.recurrenceInterval ?? "DAILY");
  const [audience, setAudience] = useState<QuestionAudience>(question?.audience ?? "ALL");
  const isRecurring = schedule !== "EXACT_TIME";
  const targetIds = question?.targetUsers.map(({ id }) => id) ?? [];
  const field = (name: string) => `${name}-${isCopy ? "copy" : question?.id ?? "new"}`;

  return (
    <ActionForm action={isNew ? createQuestion : updateQuestion} success={isNew ? "Вопрос создан" : "Вопрос сохранён"} className="space-y-6">
      {!isNew && <input type="hidden" name="id" value={question.id} />}

      <Section title="Что спросить">
        <Field label="Текст вопроса" htmlFor={field("text")}>
          <input id={field("text")} name="text" defaultValue={question?.text} required autoFocus={!question} className="field" placeholder="Например: сколько звонков сделано сегодня?" />
        </Field>
        <Field label="Как отвечать" htmlFor={field("type")}>
          <select id={field("type")} name="type" value={type} onChange={(e) => setType(e.target.value)} className="field">
            {Object.entries(QUESTION_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        {(type === "SELECT" || type === "MULTI_SELECT") && (
          <Field label="Варианты ответа" htmlFor={field("options")} note="Через запятую. Бот покажет их кнопками.">
            <input id={field("options")} name="options" defaultValue={question?.options.join(", ")} required className="field" placeholder="Отлично, Нормально, Плохо" />
          </Field>
        )}
      </Section>

      <Section title="Когда спросить">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Как часто" htmlFor={field("schedule")}>
            <select id={field("schedule")} name="schedule" value={schedule} onChange={(e) => setSchedule(e.target.value as Schedule)} className="field">
              <option value="DAILY">Каждый день</option>
              <option value="WEEKLY">Раз в неделю</option>
              <option value="EXACT_TIME">Один раз</option>
            </select>
          </Field>
          {schedule === "WEEKLY" && (
            <Field label="В какой день" htmlFor={field("day")}>
              <select id={field("day")} name="recurrenceDay" defaultValue={question?.recurrenceDay ?? 1} className="field">
                {WEEKLY_DAYS.map((label, day) => day > 0 && <option key={day} value={day}>{label}</option>)}
              </select>
            </Field>
          )}
          {isRecurring ? (
            <Field label="Во сколько" htmlFor={field("time")} hint="По часовому поясу каждого сотрудника: у всех вопрос придёт в это время по местным часам.">
              <input id={field("time")} type="time" name="recurrenceTime" defaultValue={question?.recurrenceTime ?? "09:00"} required className="field" />
            </Field>
          ) : (
            <Field label="Дата и время" htmlFor={field("exact")} note={`По времени компании: ${timezoneName}`}>
              <input id={field("exact")} type="datetime-local" name="exactTime" defaultValue={question?.exactTime && !isCopy ? toInputDateTime(question.exactTime, timezone) : ""} required className="field" />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Кого спросить">
        <Field label="Кому задать вопрос" htmlFor={field("audience")}>
          <select id={field("audience")} name="audience" value={audience} onChange={(e) => setAudience(e.target.value as QuestionAudience)} className="field">
            <option value="ALL">Всем сотрудникам</option>
            <option value="ROLES">Сотрудникам с выбранными ролями</option>
            <option value="USERS">Выбранным сотрудникам</option>
          </select>
        </Field>
        {audience === "ROLES" && (
          <fieldset>
            <legend className="mb-1.5 font-medium">Роли</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {roles.map(({ id, name }) => (
                <CheckField key={id} name="roleIds" value={id} label={name} defaultChecked={question?.targetRoles.some((role) => role.id === id)} />
              ))}
              {roles.length === 0 && <p className="text-muted">Ролей пока нет. Их создают в разделе «Роли».</p>}
            </div>
          </fieldset>
        )}
        {audience === "USERS" && (
          <PeoplePicker label="Сотрудники" name="userIds" people={people.filter(({ id, isActive }) => isActive || targetIds.includes(id))} defaultSelected={targetIds} emptyText="Сотрудников пока нет." />
        )}
      </Section>

      <Section title="Дополнительно">
        <div>
          <CheckField name="remindUntilAnswered" defaultChecked={question?.remindUntilAnswered ?? false} label="Напоминать, если не ответили" hint="Бот повторит вопрос через 3 часа, всего до трёх раз и только в рабочее время." />
          <CheckField name="includeInReport" defaultChecked={question?.includeInReport ?? true} label="Добавлять ответы в ИИ-отчёты" hint="Ответы попадут в сводки на странице «ИИ-отчёты» и в ответы бота на вопросы о команде." />
        </div>
      </Section>

      <SubmitButton>{isNew ? "Создать вопрос" : "Сохранить"}</SubmitButton>
    </ActionForm>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="pb-2 border-b font-semibold">{title}</h3>
      {children}
    </section>
  );
}
