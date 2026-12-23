import type { TaskStatus } from "@standup/shared";

// Отдельно от компонентов: файл нужен и серверным страницам, и браузеру

export const STATUS_ORDER: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];

export const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO: "bg-todo-soft text-todo-ink",
  IN_PROGRESS: "bg-progress-soft text-progress-ink",
  BLOCKED: "bg-blocked-soft text-blocked-ink",
  DONE: "bg-done-soft text-done-ink",
};

export const STATUS_DOTS: Record<TaskStatus, string> = {
  TODO: "bg-todo", IN_PROGRESS: "bg-progress", BLOCKED: "bg-blocked", DONE: "bg-done",
};
