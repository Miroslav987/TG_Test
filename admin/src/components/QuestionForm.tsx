"use client";
import { useState } from "react";
import type { Question } from "@standup/shared";
import { createQuestion, updateQuestion } from "../actions/questions";
import { toInputDateTime } from "../lib/format";
import { QUESTION_TYPES, WEEKLY_DAYS } from "../lib/questions";
import ActionForm, { SubmitButton } from "./ActionForm";
import { CheckField, Field } from "./ui";

type Option = { id: string; name: string };

/** Когда отправлять: в форме это один выбор, а на сервер уходит парой полей. */
type Schedule = "DAILY" | "WEEKLY" | "EXACT_TIME";
type Target = "GENERAL" | "ROLE" | "USER";

export default function QuestionForm({ roles, users, timezoneName, timezone, question }: {
  roles: Option[];
  users: Option[];
  timezone: string;
  /** Пояс компании словами. */
  timezoneName: string;
  question?: Question;
}) {
  const [type, setType] = useState<string>(question?.type ?? "TEXT");
  const [schedule, setSchedule] = useState<Schedule>(
    question?.scheduleType === "EXACT_TIME" ? "EXACT_TIME" : question?.recurrenceInterval ?? "DAILY");
  const [target, setTarget] = useState<Target>(question?.targetRoleId ? "ROLE" : question?.targetUserId ? "USER" : "GENERAL");
  const isRecurring = schedule !== "EXACT_TIME";
  const field = (name: string) => `${name}-${question?.id ?? "new"}`;

  return (
    <ActionForm action={question ? updateQuestion : createQuestion} success={question ? "Вопрос сохранён" : "Вопрос создан"} className="space-y-6">
      {question && <input type="hidden" name="id" value={question.id} />}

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
        <input type="hidden" name="scheduleType" value={isRecurring ? "RECURRING" : "EXACT_TIME"} />
        {isRecurring && <input type="hidden" name="recurrenceInterval" value={schedule} />}
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Как часто" htmlFor={field("schedule")}>
            <select id={field("schedule")} value={schedule} onChange={(e) => setSchedule(e.target.value as Schedule)} className="field">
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
              <input id={field("exact")} type="datetime-local" name="exactTime" defaultValue={question?.exactTime ? toInputDateTime(question.exactTime, timezone) : ""} required className="field" />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Кого спросить">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Кому задать вопрос" htmlFor={field("target")}>
            <select id={field("target")} name="targetType" value={target} onChange={(e) => setTarget(e.target.value as Target)} className="field">
              <option value="GENERAL">Всем сотрудникам</option>
              <option value="ROLE">Сотрудникам с ролью</option>
              <option value="USER">Одному сотруднику</option>
            </select>
          </Field>
          {target === "ROLE" && (
            <Field label="Роль" htmlFor={field("role")}>
              <Choice id={field("role")} name="targetRoleId" options={roles} selected={question?.targetRoleId} placeholder="Выбери роль" />
            </Field>
          )}
          {target === "USER" && (
            <Field label="Сотрудник" htmlFor={field("user")}>
              <Choice id={field("user")} name="targetUserId" options={users} selected={question?.targetUserId} placeholder="Выбери сотрудника" />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Дополнительно">
        <div>
          <CheckField name="remindUntilAnswered" defaultChecked={question?.remindUntilAnswered ?? false} label="Напоминать, если не ответили" hint="Бот повторит вопрос через 3 часа, всего до трёх раз и только в рабочее время." />
          <CheckField name="includeInReport" defaultChecked={question?.includeInReport ?? true} label="Добавлять ответы в ИИ-отчёты" hint="Ответы попадут в сводки на странице «ИИ-отчёты» и в ответы бота на вопросы о команде." />
          <CheckField name="isRequired" defaultChecked={question?.isRequired ?? true} label="Пометить как обязательный" hint="Только пометка в списке вопросов. Чтобы бот добивался ответа, включи напоминания." />
        </div>
      </Section>

      <SubmitButton>{question ? "Сохранить" : "Создать вопрос"}</SubmitButton>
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

function Choice({ id, name, options, selected, placeholder }: {
  id: string; name: string; options: Option[]; selected?: string | null; placeholder: string;
}) {
  return (
    <select id={id} name={name} defaultValue={selected ?? ""} required className="field">
      <option value="">{placeholder}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  );
}
