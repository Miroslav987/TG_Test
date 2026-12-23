import { getSettings } from "@standup/shared";
import { updateSettings } from "../../actions/settings";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import { CheckField, Field, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { timezoneLabel, timezoneOptions } from "../../lib/timezones";

export const metadata = { title: "Настройки" };

export default async function SettingsPage() {
  await requireAdmin();
  const settings = await getSettings();

  return (
    <div className="max-w-2xl">
      <PageHeader title="Настройки" description="Общие для всей компании. Личный график каждого меняется в «Сотрудниках»." />
      <ActionForm action={updateSettings} key={JSON.stringify(settings)} success="Настройки сохранены">
        <section className="card p-5 sm:p-6 mb-4">
          <h2 className="mb-4 text-lg font-semibold">Время</h2>
          <Field
            label="Часовой пояс компании"
            htmlFor="timezone"
            hint="У каждого сотрудника есть и свой пояс: по нему бот решает, когда писать человеку."
            note="По нему сайт показывает даты, считает отчёты по проектам и отправляет разовые вопросы."
          >
            <select id="timezone" name="timezone" defaultValue={settings.timezone} className="field sm:max-w-xs">
              {timezoneOptions(settings.timezone).map((timezone) => <option key={timezone} value={timezone}>{timezoneLabel(timezone)}</option>)}
            </select>
          </Field>
        </section>
        <section className="card p-5 sm:p-6 mb-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Сводка дня</h2>
            <p className="text-sm text-muted mt-1">Вечернее сообщение от бота: кто сдал отчёт, что заблокировано и просрочено. Приходит администраторам и руководителям проектов в их рабочие дни.</p>
          </div>
          <CheckField name="digestEnabled" defaultChecked={settings.digestEnabled} label="Присылать сводку в Telegram" />
          <Field
            label="Во сколько присылать"
            htmlFor="digestTime"
            hint="Каждый получит сводку в это время по своему часовому поясу."
            note="Лучше позже конца рабочего дня хотя бы на час: к этому времени бот уже напомнит тем, кто не сдал отчёт."
          >
            <input id="digestTime" type="time" name="digestTime" defaultValue={settings.digestTime} required className="field max-w-36" />
          </Field>
        </section>
        <SubmitButton>Сохранить настройки</SubmitButton>
      </ActionForm>
    </div>
  );
}
