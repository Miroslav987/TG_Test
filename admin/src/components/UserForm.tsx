"use client";
import { ChevronDown } from "lucide-react";
import { createUsers, updateUser } from "../actions/users";
import { DAY_NAMES, formatWorkDays } from "../lib/format";
import { timezoneLabel, timezoneOptions } from "../lib/timezones";
import ActionForm, { SubmitButton } from "./ActionForm";
import Hint from "./Hint";
import { CheckField, Field } from "./ui";

interface Schedule {
  timezone: string;
  workStart: string;
  workEnd: string;
  workDays: number[];
  morningCheckIn: boolean;
}

export interface EditableUser extends Schedule {
  id: string;
  name: string;
  roles: { id: string }[];
  projects: { id: string }[];
}

type Option = { id: string; name: string };

function RolesField({ roles, selected = [] }: { roles: Option[]; selected?: string[] }) {
  return (
    <OptionsField label="Роли" name="roleIds" options={roles} selected={selected} emptyText="Ролей пока нет. Их создают в разделе «Роли», но можно обойтись и без них.">
      Роль объединяет людей одной специальности, например «Разработчик». Бот может задавать вопросы только выбранным ролям. На права доступа роль не влияет.
    </OptionsField>
  );
}

function ProjectsField({ projects, selected = [] }: { projects: Option[]; selected?: string[] }) {
  return (
    <OptionsField label="Проекты" name="projectIds" options={projects} selected={selected} emptyText="Действующих проектов пока нет.">
      Участнику проекта можно поручать задачи. Руководителя проекта назначают на странице «Проекты».
    </OptionsField>
  );
}

function OptionsField({ label, name, options, selected, emptyText, children }: {
  label: string; name: string; options: Option[]; selected: string[]; emptyText: string; children: React.ReactNode;
}) {
  return (
    <fieldset>
      <legend className="float-left mr-1.5 mb-1.5 font-medium">{label}</legend>
      <Hint about={label}>{children}</Hint>
      <div className="clear-both flex flex-wrap gap-x-5 gap-y-1">
        {options.map((option) => <CheckField key={option.id} name={name} value={option.id} label={option.name} defaultChecked={selected.includes(option.id)} />)}
        {options.length === 0 && <p className="text-muted">{emptyText}</p>}
      </div>
    </fieldset>
  );
}

function ScheduleFields({ schedule, idSuffix }: { schedule: Schedule; idSuffix: string }) {
  const field = (name: string) => `${name}-${idSuffix}`;
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Часовой пояс" htmlFor={field("timezone")} hint="По нему бот решает, когда писать этому человеку." className="col-span-2">
          <select id={field("timezone")} name="timezone" defaultValue={schedule.timezone} className="field">
            {timezoneOptions(schedule.timezone).map((timezone) => <option key={timezone} value={timezone}>{timezoneLabel(timezone)}</option>)}
          </select>
        </Field>
        <Field label="Начало работы" htmlFor={field("start")}>
          <input id={field("start")} type="time" name="workStart" defaultValue={schedule.workStart} required className="field" />
        </Field>
        <Field label="Конец работы" htmlFor={field("end")} hint="Если через час после этого времени отчёта нет, бот напомнит о нём.">
          <input id={field("end")} type="time" name="workEnd" defaultValue={schedule.workEnd} required className="field" />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1.5 font-medium">Рабочие дни</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {DAY_NAMES.slice(1).map((label, index) => (
            <CheckField key={label} name="workDays" value={String(index + 1)} label={label} defaultChecked={schedule.workDays.includes(index + 1)} />
          ))}
        </div>
      </fieldset>
      <CheckField
        name="morningCheckIn"
        label="Предлагать план на день по утрам"
        defaultChecked={schedule.morningCheckIn}
        hint="В начале рабочего дня бот предложит выбрать задачи на сегодня. Вечером в «Итогах дня» видно, что из плана сделано."
      />
    </>
  );
}

/** Профиль и график сотрудника. */
export default function UserForm({ user, roles, projects }: { user: EditableUser; roles: Option[]; projects: Option[] }) {
  return (
    <ActionForm action={updateUser} success="Профиль сохранён" className="space-y-5">
      <input type="hidden" name="userId" value={user.id} />
      <Field label="Имя" htmlFor={`name-${user.id}`}>
        <input id={`name-${user.id}`} name="name" defaultValue={user.name} required maxLength={100} className="field" />
      </Field>
      <ProjectsField projects={projects} selected={user.projects.map(({ id }) => id)} />
      <RolesField roles={roles} selected={user.roles.map(({ id }) => id)} />
      <ScheduleFields schedule={user} idSuffix={user.id} />
      <SubmitButton>Сохранить</SubmitButton>
    </ActionForm>
  );
}

/** Один или сразу несколько новых сотрудников. Роли, проекты и график у них общие, потом их можно изменить у каждого. */
export function NewUsersForm({ roles, projects, timezone }: { roles: Option[]; projects: Option[]; timezone: string }) {
  const schedule: Schedule = { timezone, workStart: "10:00", workEnd: "19:00", workDays: [1, 2, 3, 4, 5], morningCheckIn: false };
  return (
    <ActionForm action={createUsers} success="Готово. Ссылки-приглашения — в начале страницы" className="space-y-5">
      <Field label="Имена" htmlFor="new-names" note="Можно добавить сразу нескольких: каждое имя с новой строки.">
        <textarea id="new-names" name="names" required autoFocus rows={3} placeholder={"Айгуль Садыкова\nАзамат Токтогулов"} className="field" />
      </Field>
      <ProjectsField projects={projects} />
      <RolesField roles={roles} />
      <details className="group rounded-lg border border-line-strong">
        <summary className="flex items-center gap-2 px-3 py-2.5 font-medium">
          График
          <span className="font-normal text-muted">{formatWorkDays(schedule.workDays)}, {schedule.workStart}–{schedule.workEnd}</span>
          <ChevronDown className="ml-auto size-4 text-muted group-open:rotate-180 transition-transform" />
        </summary>
        <div className="space-y-5 p-3 border-t"><ScheduleFields schedule={schedule} idSuffix="new" /></div>
      </details>
      <SubmitButton>Добавить</SubmitButton>
    </ActionForm>
  );
}
