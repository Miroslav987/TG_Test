import { updateUser } from "../actions/users";
import { DAY_NAMES } from "../lib/format";
import { timezoneLabel, timezoneOptions } from "../lib/timezones";
import ActionForm, { SubmitButton } from "./ActionForm";
import Hint from "./Hint";
import { CheckField, Field } from "./ui";

export interface EditableUser {
  id: string;
  name: string;
  roles: { id: string }[];
  timezone: string;
  workStart: string;
  workEnd: string;
  workDays: number[];
  morningCheckIn: boolean;
}

type RoleOption = { id: string; name: string };

export function RolesField({ roles, selected = [] }: { roles: RoleOption[]; selected?: string[] }) {
  return (
    <fieldset>
      <legend className="float-left mr-1.5 mb-1.5 font-medium">Роли</legend>
      <Hint about="Роли">Роль объединяет людей одной специальности, например «Разработчик». Бот может задавать вопросы только выбранной роли. На права доступа роль не влияет.</Hint>
      <div className="clear-both flex flex-wrap gap-x-5 gap-y-1">
        {roles.map(({ id, name }) => <CheckField key={id} name="roleIds" value={id} label={name} defaultChecked={selected.includes(id)} />)}
        {roles.length === 0 && <p className="text-muted">Ролей пока нет. Их создают в разделе «Роли», но можно обойтись и без них.</p>}
      </div>
    </fieldset>
  );
}

/** Профиль и график сотрудника. */
export default function UserForm({ user, roles }: { user: EditableUser; roles: RoleOption[] }) {
  const field = (name: string) => `${name}-${user.id}`;
  return (
    <ActionForm action={updateUser} success="Профиль сохранён" className="space-y-5">
      <input type="hidden" name="userId" value={user.id} />
      <Field label="Имя" htmlFor={field("name")}>
        <input id={field("name")} name="name" defaultValue={user.name} required className="field" />
      </Field>
      <RolesField roles={roles} selected={user.roles.map(({ id }) => id)} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Часовой пояс" htmlFor={field("timezone")} hint="По нему бот решает, когда писать этому человеку." className="col-span-2">
          <select id={field("timezone")} name="timezone" defaultValue={user.timezone} className="field">
            {timezoneOptions(user.timezone).map((timezone) => <option key={timezone} value={timezone}>{timezoneLabel(timezone)}</option>)}
          </select>
        </Field>
        <Field label="Начало работы" htmlFor={field("start")}>
          <input id={field("start")} type="time" name="workStart" defaultValue={user.workStart} required className="field" />
        </Field>
        <Field label="Конец работы" htmlFor={field("end")} hint="Если через час после этого времени отчёта нет, бот напомнит о нём.">
          <input id={field("end")} type="time" name="workEnd" defaultValue={user.workEnd} required className="field" />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1.5 font-medium">Рабочие дни</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {DAY_NAMES.slice(1).map((label, index) => (
            <CheckField key={label} name="workDays" value={String(index + 1)} label={label} defaultChecked={user.workDays.includes(index + 1)} />
          ))}
        </div>
      </fieldset>
      <CheckField
        name="morningCheckIn"
        label="Предлагать план на день по утрам"
        defaultChecked={user.morningCheckIn}
        hint="В начале рабочего дня бот предложит выбрать задачи на сегодня. Вечером в «Итогах дня» видно, что из плана сделано."
      />
      <SubmitButton>Сохранить</SubmitButton>
    </ActionForm>
  );
}
