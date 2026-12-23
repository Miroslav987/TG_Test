import { formatDeadline, isOverdue } from "@standup/shared/dates";

/** `today` — сегодняшняя дата `yyyy-MM-dd` в поясе того, кому показываем. */
export default function DeadlineBadge({ task, today }: { task: { deadline: Date | null; status: string }; today: string }) {
  if (!task.deadline) return null;
  return isOverdue(task, today)
    ? <span className="text-xs text-red-600 font-medium">🔥 Просрочено, срок {formatDeadline(task.deadline)}</span>
    : <span className="text-xs text-gray-500">📅 Срок: {formatDeadline(task.deadline)}</span>;
}
