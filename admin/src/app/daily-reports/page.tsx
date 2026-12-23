import Link from "next/link";
import {
  formatDeadline, formatDraft, getDaySummary, getSettings, toDraft, type DayState, type DaySummary,
} from "@standup/shared";
import StatusSelect from "../../components/StatusSelect";
import { requireManager } from "../../lib/auth";
import { formatDateTime, formatTime } from "../../lib/format";
import { listPeople } from "../../lib/people";

const STATES: Record<DayState, { label: string; color: string }> = {
  SUBMITTED: { label: "✅ Отчёт сдан", color: "bg-green-100 text-green-800" },
  MISSING: { label: "⏳ Не сдал(а)", color: "bg-orange-100 text-orange-800" },
  ABSENT: { label: "🏖 Отсутствует", color: "bg-sky-100 text-sky-800" },
  PAUSED: { label: "⏸ На паузе", color: "bg-gray-200 text-gray-700" },
  DAY_OFF: { label: "😴 Выходной", color: "bg-gray-200 text-gray-700" },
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
    <div>
      <h1 className="text-2xl font-bold mb-4 text-gray-900">Итоги дня</h1>
      <div className="flex flex-wrap gap-2 mb-6 text-sm">
        <span className="text-gray-500 mr-2">{formatDateTime(now, settings.timezone)}</span>
        {ORDER.map((state) => {
          const count = people.filter((person) => person.state === state).length;
          return count > 0 && <span key={state} className={`px-2 py-0.5 rounded ${STATES[state].color}`}>{STATES[state].label}: {count}</span>;
        })}
      </div>

      {(blockers.length > 0 || overdue.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
          {blockers.length > 0 && (
            <section className="bg-white border border-red-200 rounded-lg p-4 text-sm">
              <h2 className="font-bold text-red-800 mb-2">⛔ Заблокировано ({blockers.length})</h2>
              <ul className="space-y-2">
                {blockers.map(({ id, task, reason, helper, createdAt }) => (
                  <li key={id}>
                    <Link href={`/tasks/${task.id}`} className="font-medium hover:text-blue-600">{task.title}</Link>
                    <div className="text-xs text-gray-500">
                      {task.assignee?.name ?? "Без исполнителя"} · с {formatDateTime(createdAt, settings.timezone)}{helper && ` · ждёт: ${helper.name}`}
                    </div>
                    <div className="text-gray-700">{reason}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {overdue.length > 0 && (
            <section className="bg-white border border-orange-200 rounded-lg p-4 text-sm">
              <h2 className="font-bold text-orange-800 mb-2">🔥 Просрочено ({overdue.length})</h2>
              <ul className="space-y-2">
                {overdue.map((task) => (
                  <li key={task.id}>
                    <Link href={`/tasks/${task.id}`} className="font-medium hover:text-blue-600">{task.title}</Link>
                    <div className="text-xs text-gray-500">{task.assignee?.name ?? "Без исполнителя"} · срок {formatDeadline(task.deadline!)}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {people.length === 0 && <p className="text-gray-500 bg-white p-6 rounded-lg border">В проектах пока нет участников.</p>}
      <div className="space-y-6">
        {people.map((person) => <PersonCard key={person.user.id} person={person} helpers={helpers} />)}
      </div>
    </div>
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

  return (
    <div className="bg-white border rounded-lg shadow-sm overflow-hidden">
      <div className={`bg-gray-50 px-4 py-3 flex flex-wrap justify-between items-center gap-2 ${hasDetails ? "border-b" : ""}`}>
        <h3 className="font-bold text-gray-800 text-lg">{user.name}</h3>
        <div className="flex items-center gap-2 text-xs">
          {away && <span className="text-gray-500">{away}</span>}
          <span className={`px-2 py-1 rounded font-medium ${STATES[state].color}`}>{STATES[state].label}</span>
        </div>
      </div>

      {hasDetails && (
        <div className="p-5 flex flex-col md:flex-row gap-6">
          <div className="flex-1">
            <Heading>Текст отчёта</Heading>
            {reports.map((report) => (
              <div key={report.id} className="mb-3">
                <div className="text-xs text-gray-500 mb-1">{formatTime(report.createdAt, user.timezone)}</div>
                <div className="bg-gray-50 p-4 rounded border text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {report.answers.map((answer) => answer.value).join("\n\n") || "Без текста, только задачи"}
                </div>
              </div>
            ))}
            {reports.length === 0 && <p className="text-sm text-gray-400 italic">Отчёта пока нет.</p>}
          </div>

          <div className="flex-1">
            {(plannedTasks.length > 0 || planAnswers.length > 0) && (
              <div className="mb-5">
                <Heading>План на день{plannedTasks.length > 0 && `: сделано ${plannedDone} из ${plannedTasks.length}`}</Heading>
                {planAnswers.map((answer) => <p key={answer.id} className="text-sm whitespace-pre-wrap mb-2">{answer.value}</p>)}
                <TaskRows tasks={plannedTasks} helpers={helpers} />
              </div>
            )}
            <Heading>{plannedTasks.length > 0 ? "Другие задачи за сегодня" : "Задачи за сегодня"}</Heading>
            {otherTasks.length > 0
              ? <TaskRows tasks={otherTasks} helpers={helpers} />
              : <p className="text-sm text-gray-400 italic">Движений по задачам не было.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h4 className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">{children}</h4>
);

function TaskRows({ tasks, helpers }: {
  tasks: DaySummary["people"][number]["plannedTasks"];
  helpers: Awaited<ReturnType<typeof listPeople>>;
}) {
  return (
    <div className="space-y-2">
      {tasks.map((task) => (
        <div key={task.id} className="text-sm p-3 border rounded flex flex-wrap justify-between items-center gap-2 bg-gray-50">
          <div>
            <Link href={`/tasks/${task.id}`} className="font-medium text-gray-900 hover:text-blue-600">{task.title}</Link>
            <div className="text-xs text-gray-500 mt-1">📁 {task.project?.name ?? "Без проекта"}</div>
          </div>
          <StatusSelect taskId={task.id} currentStatus={task.status} helpers={helpers} />
        </div>
      ))}
    </div>
  );
}
