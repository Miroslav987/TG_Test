import { formatDateStr, getSettings, isDateStr, prisma, visibleProjectsWhere } from "@standup/shared";
import { FileText, Sparkles } from "lucide-react";
import { generateAndSaveEmployeeReport, generateAndSaveReport } from "../../actions/reports";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import CopyButton from "../../components/CopyButton";
import FilterForm from "../../components/FilterForm";
import Hint from "../../components/Hint";
import ReportText from "../../components/ReportText";
import { EmptyState, Field, PageHeader, Tabs } from "../../components/ui";
import { requireManager } from "../../lib/auth";
import { formatDateTime } from "../../lib/format";

export const metadata = { title: "ИИ-отчёты" };

const PERIODS = { week: "Эта неделя", month: "Этот месяц", custom: "Свои даты" };
type Period = keyof typeof PERIODS;

const HELP = [
  { title: "Что это", text: "ИИ Gemini читает задачи, отчёты и ответы сотрудников за выбранный период и пишет короткую сводку: что сделано, что в работе и что мешает." },
  { title: "Как получить", text: "Выбери проект или сотрудника, период и нажми «Создать отчёт». Готовый отчёт сохранится ниже, под кнопкой." },
  { title: "Можно ли доверять", text: "ИИ может ошибиться. Важные выводы сверяй с задачами и «Итогами дня»." },
  { title: "Что попадает в отчёт", text: "Ответы на вопросы, у которых включено «Добавлять ответы в ИИ-отчёты». Это настраивает администратор в «Вопросах бота»." },
];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireManager();
  const { timezone } = await getSettings();
  const params = await searchParams;
  // В отчётах по сотруднику есть все его проекты, поэтому они только для админа
  const isEmployee = params.type === "employee" && viewer.isAdmin;
  const type = isEmployee ? "employee" : "project";
  const idField = isEmployee ? "userId" : "projectId";
  const period: Period = params.period === "month" || params.period === "custom" ? params.period : "week";
  const from = isDateStr(params.from) ? params.from : "";
  const to = isDateStr(params.to) ? params.to : "";

  const options = isEmployee
    ? await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })
    : await prisma.project.findMany({
      where: { isActive: true, ...visibleProjectsWhere(viewer) }, select: { id: true, name: true }, orderBy: { name: "asc" },
    });
  // Только среди доступных: чужой проект из адресной строки не откроется
  const selected = options.find(({ id }) => id === params[idField]);
  const reports = selected
    ? await prisma.report.findMany({ where: { [idField]: selected.id }, orderBy: { createdAt: "desc" } })
    : [];

  const buildUrl = (overrides: Record<string, string>) => {
    const query = { type, period, from, to, [idField]: selected?.id ?? "", ...overrides };
    return `/reports?${new URLSearchParams(Object.entries(query).filter(([, value]) => value))}`;
  };

  const isRangeReady = period !== "custom" || (from !== "" && to !== "" && from <= to);
  const problem = !selected
    ? `Сначала выбери ${isEmployee ? "сотрудника" : "проект"}.`
    : !isRangeReady ? (from && to ? "Дата начала должна быть раньше даты конца." : "Укажи обе даты.") : null;

  return (
    <>
      <PageHeader title="ИИ-отчёты" description="Короткая сводка о работе за неделю, месяц или любой другой период. Её пишет ИИ." help={HELP} />

      <section className="card p-5 sm:p-6 mb-10 space-y-6">
        <Step number={1} title="О ком отчёт">
          <div className="flex flex-wrap items-end gap-3">
            {viewer.isAdmin && (
              <Tabs
                label="О ком отчёт"
                items={[
                  { href: buildUrl({ type: "project" }), label: "Проект", isActive: !isEmployee },
                  { href: buildUrl({ type: "employee" }), label: "Сотрудник", isActive: isEmployee },
                ]}
              />
            )}
            <FilterForm key={type} path="/reports" className="flex gap-3 grow sm:max-w-sm">
              <Hidden values={{ type, period, from, to }} />
              <select name={idField} defaultValue={selected?.id ?? ""} aria-label={isEmployee ? "Сотрудник" : "Проект"} className="field">
                <option value="">{isEmployee ? "Выбери сотрудника" : "Выбери проект"}</option>
                {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </FilterForm>
          </div>
        </Step>

        <Step number={2} title="За какой период">
          <Tabs
            label="Период"
            items={Object.entries(PERIODS).map(([value, label]) => ({ href: buildUrl({ period: value }), label, isActive: value === period }))}
          />
          {period === "custom" && (
            <FilterForm path="/reports" className="flex flex-wrap items-end gap-3 mt-4">
              <Hidden values={{ type, period, [idField]: selected?.id ?? "" }} />
              <Field label="С какого дня" htmlFor="from"><input id="from" type="date" name="from" defaultValue={from} className="field" /></Field>
              <Field label="По какой день" htmlFor="to"><input id="to" type="date" name="to" defaultValue={to} className="field" /></Field>
            </FilterForm>
          )}
        </Step>

        <Step number={3} title="Создать">
          <ActionForm action={isEmployee ? generateAndSaveEmployeeReport : generateAndSaveReport} success="Отчёт готов" className="flex flex-wrap items-center gap-3">
            <Hidden values={{ [idField]: selected?.id ?? "", period, from, to }} />
            <SubmitButton icon={<Sparkles />} pendingLabel="Готовлю отчёт, не закрывай страницу…" disabled={problem !== null}>Создать отчёт</SubmitButton>
            <span className="text-sm text-muted">
              {problem ?? `${selected!.name}, ${period === "custom" ? `${formatDateStr(from)} – ${formatDateStr(to)}` : PERIODS[period].toLowerCase()}`}
            </span>
          </ActionForm>
        </Step>
      </section>

      {selected && (
        <section>
          <h2 className="flex items-center gap-2 mb-3 text-lg font-semibold">
            Готовые отчёты: {selected.name}
            <Hint about="Готовые отчёты">Здесь хранятся все отчёты, новые сверху. Старые не меняются, даже если задачи с тех пор обновились.</Hint>
          </h2>
          {reports.length === 0 && <EmptyState icon={FileText} title="Отчётов пока нет">Нажми «Создать отчёт», и он появится здесь.</EmptyState>}
          <div className="space-y-3">
            {reports.map((report, index) => (
              <details key={report.id} open={index === 0} className="group card">
                <summary className="flex items-center gap-3 px-5 py-4 font-medium">
                  <FileText className="size-[18px] text-brand" />Отчёт от {formatDateTime(report.createdAt, timezone)}
                  <span className="ml-auto text-sm font-normal text-muted group-open:hidden">Открыть</span>
                  <span className="ml-auto text-sm font-normal text-muted hidden group-open:inline">Свернуть</span>
                </summary>
                <div className="border-t p-5">
                  <ReportText text={report.content} />
                  <div className="mt-5"><CopyButton text={report.content} label="Скопировать отчёт" success="Отчёт скопирован" className="btn btn-small btn-secondary" /></div>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="grid sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-6 gap-y-3">
      <h2 className="flex items-center gap-2.5 self-start sm:pt-2 font-semibold">
        <span className="grid place-items-center size-6 rounded-full bg-brand-soft text-brand-strong text-sm">{number}</span>{title}
      </h2>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const Hidden = ({ values }: { values: Record<string, string> }) =>
  Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
