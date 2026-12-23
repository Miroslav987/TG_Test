import Link from "next/link";
import {
  formatDeadline, formatDraft, getDaySummary, getSettings, toDraft, type DayState, type DaySummary,
} from "@standup/shared";
import { Ban, Check, Flame, Hourglass, Moon, Palmtree, Pause, Users, type LucideIcon } from "lucide-react";
import Hint from "../../components/Hint";
import StatusSelect from "../../components/StatusSelect";
import { Avatar, EmptyState, PageHeader } from "../../components/ui";
import { requireManager } from "../../lib/auth";
import { formatDateTime, formatTime } from "../../lib/format";
import { listPeople } from "../../lib/people";

export const metadata = { title: "Итоги дня" };

const HELP = [
  { title: "Откуда берутся отчёты", text: "Сотрудники рассказывают боту, что сделали за день: кнопкой «Итоги дня», текстом или голосом." },
  { title: "Ждём отчёт", text: "Сегодня человек работает, но итоги ещё не прислал. Через час после конца его рабочего дня бот напомнит сам." },
  { title: "Требует внимания", text: "Задачи, которые стоят из-за препятствия, и задачи с прошедшим сроком. Нажми на название, чтобы открыть задачу." },
  { title: "Та же сводка в Telegram", text: "Бот присылает её администраторам и руководителям проектов вечером. Время выбирает администратор в «Настройках»." },
];

const STATES: Record<DayState, { label: string; color: string; icon: LucideIcon }> = {
  MISSING: { label: "Ждём отчёт", color: "bg-warn-soft text-warn-ink", icon: Hourglass },
  SUBMITTED: { label: "Отчёт сдан", color: "bg-done-soft text-done-ink", icon: Check },
  ABSENT: { label: "Отсутствует", color: "bg-progress-soft text-progress-ink", icon: Palmtree },
  PAUSED: { label: "На паузе", color: "bg-todo-soft text-todo-ink", icon: Pause },
  DAY_OFF: { label: "Выходной", color: "bg-todo-soft text-todo-ink", icon: Moon },
};

/** Сначала те, кого ждём, потом сдавшие, потом те, кто сегодня не работает. */
const ORDER: DayState[] = ["MISSING", "SUBMITTED", "ABSENT", "PAUSED", "DAY_OFF"];

export default async function DailyReportsPage() {
  const user = await requireManager();
  const now = new Date();
  const [summary, settings, helpers] = await Promise.all([
    getDaySummary(user, now), getSettings(), listPeople({ id: { not: user.id } }),
  ]);
  const { blockers, overdue } = summary;
  const people = summary.people.toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));

  return (
    <>
      <PageHeader title="Итоги дня" description={`Что происходит в команде сегодня, ${formatDateTime(now, settings.timezone)}.`} help={HELP} />

      {people.length === 0 && (
        <EmptyState icon={Users} title="В проектах пока нет участников">Добавь людей на странице «Проекты», и здесь появятся их отчёты.</EmptyState>
      )}
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-3 mb-8">
          {ORDER.map((state) => {
            const count = people.filter((person) => person.state === state).length;
            const { label, color, icon: Icon } = STATES[state];
            return count > 0 && (
              <li key={state} className="card flex items-center gap-3 pl-3 pr-5 py-3">
                <span className={`grid place-items-center size-10 rounded-lg ${color}`}><Icon className="size-5" /></span>
                <span><b className="block text-xl font-semibold leading-tight">{count}</b><span className="text-sm text-muted">{label}</span></span>
              </li>
            );
          })}
        </ul>
      )}

      {(blockers.length > 0 || overdue.length > 0) && (
        <section className="mb-10">
          <h2 className="mb-3 text-lg font-semibold">Требует внимания</h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {blockers.length > 0 && (
              <div className="card p-5 text-sm">
                <h3 className="flex items-center gap-2 mb-3 font-semibold text-blocked-ink">
                  <Ban className="size-[18px]" />Заблокировано: {blockers.length}
                  <Hint about="Заблокировано">Работа стоит, потому что сотруднику что-то мешает. Открой задачу и нажми «Решено», когда препятствие устранено.</Hint>
                </h3>
                <ul className="divide-y">
                  {blockers.map(({ id, task, reason, helper, createdAt }) => (
                    <li key={id} className="py-3 first:pt-0 last:pb-0">
                      <Link href={`/tasks/${task.id}`} className="link">{task.title}</Link>
                      <div className="break-words">{reason}</div>
                      <div className="text-xs text-muted mt-0.5">
                        {task.assignee?.name ?? "Без исполнителя"} · с {formatDateTime(createdAt, settings.timezone)}{helper && ` · ждёт: ${helper.name}`}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {overdue.length > 0 && (
              <div className="card p-5 text-sm">
                <h3 className="flex items-center gap-2 mb-3 font-semibold text-blocked-ink">
                  <Flame className="size-[18px]" />Просрочено: {overdue.length}
                  <Hint about="Просрочено">Срок прошёл, а задача ещё не выполнена. Срок и исполнителя можно изменить на странице «Проекты».</Hint>
                </h3>
                <ul className="divide-y">
                  {overdue.map((task) => (
                    <li key={task.id} className="py-3 first:pt-0 last:pb-0">
                      <Link href={`/tasks/${task.id}`} className="link">{task.title}</Link>
                      <div className="text-xs text-muted mt-0.5">{task.assignee?.name ?? "Без исполнителя"} · срок был {formatDeadline(task.deadline!)}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {people.length > 0 && <h2 className="mb-3 text-lg font-semibold">Отчёты по людям</h2>}
      <div className="space-y-4">
        {people.map((person) => <PersonCard key={person.user.id} person={person} helpers={helpers} />)}
      </div>
    </>
  );
}

function PersonCard({ person, helpers }: { person: DaySummary["people"][number]; helpers: Awaited<ReturnType<typeof listPeople>> }) {
  const { user, state, absence, partialAbsences, reports, planAnswers, plannedTasks, movedTasks } = person;
  const plannedIds = new Set(plannedTasks.map(({ id }) => id));
  const otherTasks = movedTasks.filter(({ id }) => !plannedIds.has(id));
  const hasDetails = reports.length + planAnswers.length + plannedTasks.length + movedTasks.length > 0;
  const plannedDone = plannedTasks.filter(({ status }) => status === "DONE").length;
  // Причина отсутствия бывает личной, поэтому здесь её не показываем
  const away = [...(absence ? [absence] : []), ...partialAbsences].map((item) => formatDraft(toDraft(item, user.timezone))).join("; ");

  const { label, color, icon: Icon } = STATES[state];

  return (
    <article className="card">
      <div className="p-4 sm:px-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Avatar name={user.name} />
        <div className="grow min-w-0">
          <h3 className="font-semibold truncate">{user.name}</h3>
          {away && <p className="text-sm text-muted">{away}</p>}
        </div>
        <span className={`badge ${color}`}><Icon />{label}</span>
      </div>

      {hasDetails && (
        <div className="border-t p-4 sm:p-5 grid md:grid-cols-2 gap-x-8 gap-y-6 text-sm">
          <div className="min-w-0">
            <Heading>Отчёт</Heading>
            {reports.map((report) => (
              <div key={report.id} className="mb-4 last:mb-0">
                <div className="text-xs text-muted mb-0.5">{formatTime(report.createdAt, user.timezone)}</div>
                <div className="whitespace-pre-wrap break-words leading-relaxed">
                  {report.answers.map((answer) => answer.value).join("\n\n") || "Без текста, только задачи"}
                </div>
              </div>
            ))}
            {reports.length === 0 && <p className="text-muted">Отчёта пока нет.</p>}
          </div>

          <div className="min-w-0 space-y-6">
            {(plannedTasks.length > 0 || planAnswers.length > 0) && (
              <div>
                <Heading>План на день{plannedTasks.length > 0 && `: сделано ${plannedDone} из ${plannedTasks.length}`}</Heading>
                {planAnswers.map((answer) => <p key={answer.id} className="whitespace-pre-wrap break-words mb-2">{answer.value}</p>)}
                <TaskRows tasks={plannedTasks} helpers={helpers} />
              </div>
            )}
            <div>
              <Heading>{plannedTasks.length > 0 ? "Другие задачи за сегодня" : "Задачи за сегодня"}</Heading>
              {otherTasks.length > 0
                ? <TaskRows tasks={otherTasks} helpers={helpers} />
                : <p className="text-muted">Сегодня задачи не менялись.</p>}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h4 className="mb-2 font-semibold">{children}</h4>;

function TaskRows({ tasks, helpers }: {
  tasks: DaySummary["people"][number]["plannedTasks"];
  helpers: Awaited<ReturnType<typeof listPeople>>;
}) {
  return (
    <ul className="divide-y">
      {tasks.map((task) => (
        <li key={task.id} className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap justify-between items-center gap-x-3 gap-y-2">
          <div className="min-w-0 basis-40 grow">
            <Link href={`/tasks/${task.id}`} className="link">{task.title}</Link>
            <div className="text-xs text-muted">{task.project?.name ?? "Без проекта"}</div>
          </div>
          <StatusSelect taskId={task.id} title={task.title} currentStatus={task.status} helpers={helpers} />
        </li>
      ))}
    </ul>
  );
}
