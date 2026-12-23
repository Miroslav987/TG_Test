import Link from "next/link";
import {
  calendarUsersWhere, findAbsenceOn, findPartialAbsencesOn, formatDateStr, formatDraft, fromDateStr, getSettings, isDateStr, isoDayOf, prisma,
  safeTimezone, shiftDateStr, toDateStr, toDraft,
} from "@standup/shared";
import { ChevronLeft, ChevronRight, Palmtree } from "lucide-react";
import { PageHeader, Tabs } from "../../components/ui";
import { requireUser } from "../../lib/auth";
import { DAY_NAMES } from "../../lib/format";

export const metadata = { title: "Календарь отсутствий" };

const HELP = [
  { title: "Как отметить своё отсутствие", text: "Напиши боту: «завтра выходной» или «в пятницу уйду в 15:00». Подойдёт и команда /absence. Изменить или отменить можно кнопкой «Мои отсутствия»." },
  { title: "Кого здесь видно", text: "Тебя и коллег по общим проектам. Администратор видит всех." },
  { title: "Кто видит причину", text: "Только сам человек и администраторы: наведи мышь на отмеченный день. Остальные видят лишь даты." },
];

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

  return (
    <>
      <PageHeader title="Календарь отсутствий" description="Кто из коллег и когда не работает. Проверь его, прежде чем назначить встречу или срок." help={HELP} />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Tabs
          label="Период"
          items={(["week", "month"] as const).map((option) => ({
            href: link(option, date), label: option === "week" ? "Неделя" : "Месяц", isActive: view === option,
          }))}
        />
        <div className="flex items-center gap-1.5">
          <Link href={link(view, shiftDateStr(first, -1))} className="btn btn-secondary px-2.5" aria-label="Раньше"><ChevronLeft /></Link>
          <Link href={link(view, today)} className="btn btn-secondary">Сегодня</Link>
          <Link href={link(view, shiftDateStr(last, 1))} className="btn btn-secondary px-2.5" aria-label="Позже"><ChevronRight /></Link>
        </div>
        <span className="font-semibold">{formatDateStr(first)} – {formatDateStr(last)}</span>
      </div>

      <ul className="flex flex-wrap gap-x-5 gap-y-2 mb-4 text-sm text-muted">
        <li className="flex items-center gap-2"><span className="grid place-items-center size-6 rounded bg-[#b9d3f7] text-progress-ink"><Palmtree className="size-4" /></span>Нет весь день</li>
        <li className="flex items-center gap-2"><span className="size-6 rounded bg-warn-soft border border-[#efd2a8]" />Нет часть дня</li>
        <li className="flex items-center gap-2"><span className="size-6 rounded bg-[#e9eeee] border" />Выходной по графику</li>
      </ul>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b">
              <th className="sticky left-0 bg-surface px-4 py-2 text-left font-medium text-muted">Сотрудник</th>
              {days.map((day) => (
                <th key={day} aria-current={day === today ? "date" : undefined} className={`px-1 py-2 border-l text-center text-xs font-medium ${day === today ? "bg-brand text-white" : "text-muted"}`}>
                  {DAY_NAMES[isoDayOf(day)]}<br /><span className="text-sm">{Number(day.slice(8))}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {people.map((person) => {
              const timezone = safeTimezone(person.timezone);
              return (
                <tr key={person.id}>
                  <td className="sticky left-0 bg-surface px-4 py-2.5 font-medium max-w-36 sm:max-w-56 truncate">{person.name}</td>
                  {days.map((day) => {
                    const absence = findAbsenceOn(person.absences, timezone, day);
                    const partial = findPartialAbsencesOn(person.absences, timezone, day);
                    const shown = absence ? [absence] : partial;
                    // Причина бывает личной: её видят только сам человек и администратор
                    const title = shown.map((item) =>
                      formatDraft(toDraft(item, timezone)) + ((user.isAdmin || person.id === user.id) && item.reason ? ` — ${item.reason}` : "")).join("; ");
                    const isDayOff = !person.workDays.includes(isoDayOf(day));
                    const color = absence ? "bg-[#b9d3f7] text-progress-ink" : partial.length > 0 ? "bg-warn-soft text-warn-ink" : isDayOff ? "bg-[#e9eeee]" : "";
                    return (
                      <td key={day} title={title || undefined} className={`p-1 text-center text-xs border-l ${view === "week" ? "min-w-16" : "min-w-8"} ${color}`}>
                        {absence ? <Palmtree className="size-4 mx-auto" aria-label={title} /> : partial.map((item) => `${item.startTime}–${item.endTime}`).join(", ")}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {people.length === 0 && (
              <tr><td colSpan={days.length + 1} className="p-8 text-muted text-center">Показывать пока некого.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
