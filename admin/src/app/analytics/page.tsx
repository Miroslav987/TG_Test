import Link from "next/link";
import { formatDateStr, getAnalytics, getSettings, toDateStr, type Workload } from "@standup/shared";
import { BarRow, ChartCard, StatTile } from "../../components/charts";
import { requireManager } from "../../lib/auth";

const PERIODS = [7, 30, 90];
const DEFAULT_PERIOD = 30;
const MAX_BLOCKERS = 10;

// Порядок и цвета постоянны: синий всегда «В работе»
const SERIES = [
  { key: "inProgress", label: "В работе", color: "#257de0" },
  { key: "todo", label: "К выполнению", color: "#f47230" },
  { key: "blocked", label: "Заблокировано", color: "#00b894" },
] as const satisfies { key: keyof Workload; label: string; color: string }[];

const BLUE = SERIES[0].color;

const percent = (part: number, whole: number) => Math.round((part / whole) * 100);

function formatDuration(ms: number): string {
  const hours = Math.round(ms / 3_600_000);
  if (hours < 1) return "< 1 ч";
  if (hours < 24) return `${hours} ч`;
  const rest = hours % 24;
  return `${Math.floor(hours / 24)} д${rest > 0 ? ` ${rest} ч` : ""}`;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await requireManager();
  const requested = Number((await searchParams).days);
  const days = PERIODS.includes(requested) ? requested : DEFAULT_PERIOD;
  const now = new Date();
  const [data, settings] = await Promise.all([getAnalytics(user, days, now), getSettings()]);

  const total = (row: Workload) => row.inProgress + row.todo + row.blocked;
  const maxTasks = Math.max(1, ...data.workload.map(total));
  const overdue = data.workload.filter((row) => row.overdue > 0).sort((a, b) => b.overdue - a.overdue);
  const maxOverdue = Math.max(1, ...overdue.map((row) => row.overdue));
  const overdueTotal = overdue.reduce((sum, row) => sum + row.overdue, 0);
  const expected = data.reports.reduce((sum, row) => sum + row.expected, 0);
  const submitted = data.reports.reduce((sum, row) => sum + row.submitted, 0);
  const blockers = data.openBlockers.slice(0, MAX_BLOCKERS);
  const maxAge = Math.max(1, ...blockers.map(({ ageMs }) => ageMs));

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">Аналитика</h1>
      <nav className="flex flex-wrap items-center gap-2 mb-6 text-sm" aria-label="Период">
        {PERIODS.map((period) => (
          <Link
            key={period}
            href={`/analytics?days=${period}`}
            aria-current={period === days ? "page" : undefined}
            className={`px-3 py-1.5 border rounded ${period === days ? "bg-blue-100 text-blue-700 border-blue-300" : "border-gray-300 bg-white hover:bg-gray-50"}`}
          >
            {period} дней
          </Link>
        ))}
        <span className="text-gray-500 ml-2">{formatDateStr(data.from)} – {formatDateStr(toDateStr(now, settings.timezone))}</span>
      </nav>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatTile label="Просрочено сейчас" value={String(overdueTotal)} note="открытых задач" />
        <StatTile
          label="Закрыто с опозданием"
          value={data.completedWithDeadline > 0 ? `${percent(data.completedLate, data.completedWithDeadline)}%` : "—"}
          note={data.completedWithDeadline > 0 ? `${data.completedLate} из ${data.completedWithDeadline} задач со сроком` : "нет закрытых задач со сроком"}
        />
        <StatTile
          label="Сдано отчётов"
          value={expected > 0 ? `${percent(submitted, expected)}%` : "—"}
          note={expected > 0 ? `${submitted} из ${expected}` : "отчётов ещё не было"}
        />
        <StatTile
          label="Среднее время блокировки"
          value={data.averageBlockedMs === null ? "—" : formatDuration(data.averageBlockedMs)}
          note={data.resolvedBlockers > 0 ? `снято препятствий: ${data.resolvedBlockers}` : "препятствий не снимали"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <ChartCard
          title="Нагрузка по людям"
          subtitle="Открытые задачи сейчас"
          legend={SERIES}
          columns={["Сотрудник", ...SERIES.map(({ label }) => label), "Всего"]}
          rows={data.workload.map((row) => [row.name, ...SERIES.map(({ key }) => row[key]), total(row)])}
          emptyText={data.workload.length === 0 ? "Участников пока нет." : null}
        >
          {data.workload.map((row) => (
            <BarRow
              key={row.id ?? "none"}
              name={row.name}
              value={String(total(row))}
              segments={SERIES.map(({ key, label, color }) => ({ label, color, value: row[key], text: String(row[key]) }))}
              max={maxTasks}
            />
          ))}
        </ChartCard>

        <ChartCard
          title="Доля сданных отчётов"
          subtitle="Без выходных, отсутствий и пауз"
          columns={["Сотрудник", "Сдано", "Ожидалось", "Доля"]}
          rows={data.reports.map((row) => [row.name, row.submitted, row.expected, row.expected > 0 ? `${percent(row.submitted, row.expected)}%` : "—"])}
          emptyText={data.reports.length === 0 ? "Участников пока нет." : null}
        >
          {data.reports.map((row) => (
            <BarRow
              key={row.id}
              name={row.name}
              value={row.expected > 0 ? `${percent(row.submitted, row.expected)}%` : "—"}
              segments={row.expected > 0
                ? [{ label: "Сдано", color: BLUE, value: percent(row.submitted, row.expected), text: `${row.submitted} из ${row.expected}` }]
                : []}
              max={100}
              hasTrack
            />
          ))}
        </ChartCard>

        <ChartCard
          title="Просрочено по людям"
          subtitle="Открытые задачи с прошедшим сроком"
          columns={["Сотрудник", "Просрочено"]}
          rows={overdue.map((row) => [row.name, row.overdue])}
          emptyText={overdue.length === 0 ? "Просроченных задач нет 🎉" : null}
        >
          {overdue.map((row) => (
            <BarRow
              key={row.id ?? "none"}
              name={row.name}
              value={String(row.overdue)}
              segments={[{ label: "Просрочено", color: BLUE, value: row.overdue, text: String(row.overdue) }]}
              max={maxOverdue}
            />
          ))}
        </ChartCard>

        <ChartCard
          title="Дольше всего заблокированы"
          subtitle={data.openBlockers.length > MAX_BLOCKERS ? `Первые ${MAX_BLOCKERS} из ${data.openBlockers.length}` : "Препятствия, которые ещё не сняты"}
          columns={["Задача", "Исполнитель", "Что мешает", "Сколько"]}
          rows={blockers.map(({ task, reason, ageMs }) => [task.title, task.assignee?.name ?? "—", reason, formatDuration(ageMs)])}
          emptyText={blockers.length === 0 ? "Заблокированных задач нет 🎉" : null}
        >
          {blockers.map(({ id, task, reason, ageMs }) => (
            <BarRow
              key={id}
              name={task.title}
              href={`/tasks/${task.id}`}
              value={formatDuration(ageMs)}
              segments={[{ label: task.assignee?.name ?? "Без исполнителя", color: BLUE, value: ageMs, text: reason }]}
              max={maxAge}
            />
          ))}
        </ChartCard>
      </div>
      {!user.isAdmin && <p className="text-xs text-gray-500 mt-4">Учтены только задачи проектов, которыми ты руководишь.</p>}
    </div>
  );
}
