import { getSettings } from "@standup/shared";
import { updateSettings } from "../../actions/settings";
import { requireAdmin } from "../../lib/auth";
import { timezoneOptions } from "../../lib/timezones";

export default async function SettingsPage() {
  await requireAdmin();
  const settings = await getSettings();

  return (
    <div className="max-w-md">
      <h1 className="text-2xl font-bold mb-6">Настройки</h1>
      <form action={updateSettings} key={JSON.stringify(settings)} className="bg-white border rounded-lg shadow-sm p-6 space-y-5 text-sm">
        <div>
          <label htmlFor="timezone" className="block font-medium text-gray-700 mb-1">Часовой пояс компании</label>
          <select id="timezone" name="timezone" defaultValue={settings.timezone} className="w-full p-2 border rounded">
            {timezoneOptions(settings.timezone).map((timezone) => <option key={timezone} value={timezone}>{timezone}</option>)}
          </select>
          <p className="text-xs text-gray-500 mt-1">По нему считаются отчёты по проектам и время разовых вопросов. У каждого сотрудника свой пояс в профиле.</p>
        </div>
        <div className="border-t pt-5">
          <label className="flex items-center gap-2 font-medium text-gray-700 cursor-pointer">
            <input type="checkbox" name="digestEnabled" defaultChecked={settings.digestEnabled} className="h-4 w-4" />
            Присылать сводку дня в Telegram
          </label>
          <label htmlFor="digestTime" className="block text-gray-700 mt-3 mb-1">Время сводки</label>
          <input id="digestTime" type="time" name="digestTime" defaultValue={settings.digestTime} required className="p-2 border rounded" />
          <p className="text-xs text-gray-500 mt-1">
            Получают администраторы и руководители проектов в свои рабочие дни, по своему поясу. Сотрудникам, которые не сдали
            отчёт, бот напоминает через час после конца работы, поэтому сводку лучше ставить позже.
          </p>
        </div>
        <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">Сохранить</button>
      </form>
    </div>
  );
}
