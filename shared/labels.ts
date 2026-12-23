import type { TaskStatus } from "@prisma/client";

// Без обращений к базе: файл подключают и компоненты, которые работают в браузере

export const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "К выполнению",
  IN_PROGRESS: "В работе",
  BLOCKED: "Заблокирована",
  DONE: "Выполнена",
};
