import Link from "next/link";
import {
  calendarUsersWhere, findAbsenceOn, findPartialAbsencesOn, formatDateStr, formatDraft, fromDateStr, getSettings, isDateStr, isoDayOf, prisma,
  safeTimezone, shiftDateStr, toDateStr, toDraft,
} from "@standup/shared";
import { requireUser } from "../../lib/auth";

const DAY_NAMES = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function getRange(view: "week" | "month", date: string) {
  if (view === "week") {
    const first = shiftDateStr(date, 1 - isoDayOf(date));
    return { first, last: shiftDateStr(first, 6) };
  }
  const first = `${date.slice(0, 7)}-01`;
  // 32-й день от начала месяца всегда попадает в следующий месяц
  const nextMonth = `${shiftDateStr(first, 31).slice(0, 7)}-01`;
  return { first, last: shiftDateStr(nextMonth, -1) };
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const settings = await getSettings();
  const today = toDateStr(new Date(), settings.timezone);
  const view = params.view === "month" ? "month" : "week";
  const date = isDateStr(params.date) ? params.date : today;
  const { first, last } = getRange(view, date);

  const days: string[] = [];
  for (let day = first; day <= last; day = shiftDateStr(day, 1)) days.push(day);

  const people = await prisma.user.findMany({
    where: { isActive: true, ...calendarUsersWhere(user) },
    include: {
      // Запас в сутки: границы отсутствия считаются в поясе сотрудника
      absences: { where: { status: "ACTIVE", endDate: { gte: fromDateStr(shiftDateStr(first, -1), settings.timezone) } } },
    },
    orderBy: { name: "asc" },
  });

  const link = (nextView: string, nextDate: string) => `/calendar?view=${nextView}&date=${nextDate}`;
  const buttonClass = "px-3 py-1.5 border rounded text-sm bg-white hover:bg-gray-50";

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Календарь отсутствий</h1>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link href={link(view, shiftDateStr(first, -1))} className={buttonClass} aria-label="Раньше">←</Link>
        <Link href={link(view, today)} className={buttonClass}>Сегодня</Link>
        <Link href={link(view, shiftDateStr(last, 1))} className={buttonClass} aria-label="Позже">→</Link>
        <span className="font-medium mx-2">{formatDateStr(first)} – {formatDateStr(last)}</span>
        {(["week", "month"] as const).map((option) => (
          <Link key={option} href={link(option, date)} className={`${buttonClass} ${view === option ? "!bg-blue-100 text-blue-700 border-blue-300" : ""}`}>
            {option === "week" ? "Неделя" : "Месяц"}
          </Link>
        ))}
      </div>

      <div className="bg-white border rounded-lg shadow-sm overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-gray-50 border-b">
              <th className="p-2 text-left font-medium sticky left-0 bg-gray-50">Сотрудник</th>
              {days.map((day) => (
                <th key={day} className={`p-1 font-medium text-center ${day === today ? "text-blue-700 bg-blue-50" : "text-gray-600"}`}>
                  {DAY_NAMES[isoDayOf(day)]}<br />{Number(day.slice(8))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {people.map((person) => {
              const timezone = safeTimezone(person.timezone);
              return (
                <tr key={person.id}>
                  <td className="p-2 font-medium whitespace-nowrap sticky left-0 bg-white">{person.name}</td>
                  {days.map((day) => {
                    const absence = findAbsenceOn(person.absences, timezone, day);
                    const partial = findPartialAbsencesOn(person.absences, timezone, day);
                    const shown = absence ? [absence] : partial;
                    // Причина бывает личной: её видят только сам человек и администратор
                    const title = shown.map((item) =>
                      formatDraft(toDraft(item, timezone)) + ((user.isAdmin || person.id === user.id) && item.reason ? ` — ${item.reason}` : "")).join("; ");
                    const isDayOff = !person.workDays.includes(isoDayOf(day));
                    const color = absence ? "bg-sky-200" : partial.length > 0 ? "bg-amber-100" : isDayOff ? "bg-gray-200" : "";
                    return (
                      <td key={day} title={title || undefined} className={`p-1 text-center border-l min-w-7 ${color}`}>
                        {absence ? "🏖" : partial.map((item) => `${item.startTime}–${item.endTime}`).join(", ")}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {people.length === 0 && (
              <tr><td colSpan={days.length + 1} className="p-4 text-gray-500 text-center">Показывать пока некого.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-4 mt-3 text-xs text-gray-600">
        <span><span className="inline-block w-3 h-3 bg-sky-200 align-middle mr-1" />Нет весь день</span>
        <span><span className="inline-block w-3 h-3 bg-amber-100 border align-middle mr-1" />Нет часть дня</span>
        <span><span className="inline-block w-3 h-3 bg-gray-200 align-middle mr-1" />Выходной по графику</span>
      </div>
    </div>
  );
}
