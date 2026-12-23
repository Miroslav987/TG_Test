import { formatDateStr, getAnalytics, getSettings, toDateStr, type Workload } from "@standup/shared";
import { BarRow, ChartCard, StatTile } from "../../components/charts";
import { PageHeader, Tabs } from "../../components/ui";
import { requireManager } from "../../lib/auth";

const PERIODS = [7, 30, 90];
const DEFAULT_PERIOD = 30;
const MAX_BLOCKERS = 10;

// Цвета те же, что у статусов на остальных страницах
const SERIES = [
  { key: "inProgress", label: "В работе", color: "var(--color-progress)" },
  { key: "todo", label: "К выполнению", color: "var(--color-todo)" },
  { key: "blocked", label: "Заблокировано", color: "var(--color-blocked)" },
] as const satisfies { key: keyof Workload; label: string; color: string }[];

const BRAND = "var(--color-brand)";
const RED = "var(--color-blocked)";

export const metadata = { title: "Аналитика" };

const HELP = [
  { title: "Период", text: "Влияет на долю сданных отчётов, опоздания и время блокировки. Нагрузка, просроченные и заблокированные задачи всегда показаны на сейчас." },
  { title: "Нагрузка по людям", text: "Чем длиннее полоса, тем больше у человека открытых задач. Много красного — значит, работа стоит." },
  { title: "Точные числа", text: "Наведи мышь на полосу или открой «Показать таблицей» под графиком." },
];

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
    <>
      <PageHeader title="Аналитика" description={user.isAdmin ? "Кто перегружен, где срываются сроки и как команда сдаёт отчёты." : "Кто перегружен и где срываются сроки. Учтены только проекты, которыми ты руководишь."} help={HELP} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-6">
        <Tabs label="Период" items={PERIODS.map((period) => ({ href: `/analytics?days=${period}`, label: `${period} дней`, isActive: period === days }))} />
        <span className="text-sm text-muted">{formatDateStr(data.from)} – {formatDateStr(toDateStr(now, settings.timezone))}</span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatTile label="Просрочено сейчас" hint="Открытые задачи, у которых срок уже прошёл. От выбранного периода не зависит." value={String(overdueTotal)} note="открытых задач" />
        <StatTile
          label="Закрыто с опозданием"
          hint="Доля задач, выполненных позже срока. Задачи без срока не считаются."
          value={data.completedWithDeadline > 0 ? `${percent(data.completedLate, data.completedWithDeadline)}%` : "—"}
          note={data.completedWithDeadline > 0 ? `${data.completedLate} из ${data.completedWithDeadline} задач со сроком` : "нет закрытых задач со сроком"}
        />
        <StatTile
          label="Сдано отчётов"
          hint="Сколько вечерних отчётов сдали из тех, что ожидались. Выходные, отсутствия и паузы не считаются."
          value={expected > 0 ? `${percent(submitted, expected)}%` : "—"}
          note={expected > 0 ? `${submitted} из ${expected}` : "отчётов ещё не было"}
        />
        <StatTile
          label="Среднее время блокировки"
          hint="Сколько в среднем задача стояла, пока препятствие не сняли."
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
                ? [{ label: "Сдано", color: BRAND, value: percent(row.submitted, row.expected), text: `${row.submitted} из ${row.expected}` }]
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
          emptyText={overdue.length === 0 ? "Просроченных задач нет." : null}
        >
          {overdue.map((row) => (
            <BarRow
              key={row.id ?? "none"}
              name={row.name}
              value={String(row.overdue)}
              segments={[{ label: "Просрочено", color: RED, value: row.overdue, text: String(row.overdue) }]}
              max={maxOverdue}
            />
          ))}
        </ChartCard>

        <ChartCard
          title="Дольше всего заблокированы"
          subtitle={data.openBlockers.length > MAX_BLOCKERS ? `Первые ${MAX_BLOCKERS} из ${data.openBlockers.length}` : "Препятствия, которые ещё не сняты"}
          columns={["Задача", "Исполнитель", "Что мешает", "Сколько"]}
          rows={blockers.map(({ task, reason, ageMs }) => [task.title, task.assignee?.name ?? "—", reason, formatDuration(ageMs)])}
          emptyText={blockers.length === 0 ? "Заблокированных задач нет." : null}
        >
          {blockers.map(({ id, task, reason, ageMs }) => (
            <BarRow
              key={id}
              name={task.title}
              href={`/tasks/${task.id}`}
              value={formatDuration(ageMs)}
              segments={[{ label: task.assignee?.name ?? "Без исполнителя", color: RED, value: ageMs, text: reason }]}
              max={maxAge}
            />
          ))}
        </ChartCard>
      </div>
    </>
  );
}
