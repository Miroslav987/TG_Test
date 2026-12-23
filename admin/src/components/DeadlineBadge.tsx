import { CalendarClock, Flame } from "lucide-react";
import { deadlineToStr, formatDeadline, isOverdue, shiftDateStr } from "@standup/shared/dates";

/** `today` — сегодняшняя дата `yyyy-MM-dd` в поясе того, кому показываем. */
export default function DeadlineBadge({ task, today }: { task: { deadline: Date | null; status: string }; today: string }) {
  if (!task.deadline) return null;
  const date = formatDeadline(task.deadline);
  if (isOverdue(task, today)) {
    return <span className="badge bg-blocked-soft text-blocked-ink"><Flame />Просрочено, срок был {date}</span>;
  }
  const day = deadlineToStr(task.deadline);
  if (task.status !== "DONE" && (day === today || day === shiftDateStr(today, 1))) {
    return <span className="badge bg-warn-soft text-warn-ink"><CalendarClock />{day === today ? "Срок сегодня" : "Срок завтра"}</span>;
  }
  return <span className="badge px-0 text-muted font-normal"><CalendarClock />Срок {date}</span>;
}
