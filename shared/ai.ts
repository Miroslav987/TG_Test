import type { Prisma } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "./client";
import { DEFAULT_TIMEZONE, deadlineToStr, isOverdue, toDateStr } from "./dates";
import { getGeminiModel, parseModelJson, REPORT_TIMEOUT_MS } from "./gemini";
import { STATUS_LABELS } from "./labels";
import { getStreak } from "./streak";

/** Задачи для отчёта: завершённые внутри периода и открытые сейчас. */
const reportTasksWhere = (startDate: Date, endDate: Date): Prisma.TaskWhereInput => ({
  createdAt: { lte: endDate },
  OR: [{ status: { not: "DONE" } }, { completedAt: { gte: startDate, lte: endDate } }],
});

const reportTasksInclude = {
  project: { select: { name: true } },
  assignee: { select: { name: true, roles: { select: { name: true } } } },
  blockers: { where: { resolvedAt: null }, select: { reason: true, createdAt: true, helper: { select: { name: true } } } },
} satisfies Prisma.TaskInclude;

/** Описание задачи для модели: только то, что относится к делу, без ID. По-русски, чтобы служебные слова не попадали в отчёт. */
function describeTask(task: Prisma.TaskGetPayload<{ include: typeof reportTasksInclude }>, timezone: string, today: string) {
  const [blocker] = task.blockers;
  return {
    title: task.title,
    статус: STATUS_LABELS[task.status],
    ...(task.completedAt ? { выполнена: toDateStr(task.completedAt, timezone) } : {}),
    ...(task.deadline ? { срок: deadlineToStr(task.deadline), просрочена: isOverdue(task, today) ? "да" : "нет" } : {}),
    ...(blocker ? { "что мешает": blocker.reason, "мешает с": toDateStr(blocker.createdAt, timezone), "кого ждут": blocker.helper?.name } : {}),
  };
}

export async function generateProjectReport(projectId: string, startDate: Date, endDate: Date, timezone = DEFAULT_TIMEZONE) {
  const model = getGeminiModel({ timeoutMs: REPORT_TIMEOUT_MS });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { 
      users: true,
      tasks: { where: reportTasksWhere(startDate, endDate), include: reportTasksInclude }
    }
  });
  if (!project) throw new Error("Проект не найден");

  const userIds = project.users.map(u => u.id);

  // ИСПОЛЬЗУЕМ СТРОГИЙ ДИАПАЗОН startDate - endDate
  const checkIns = await prisma.checkIn.findMany({
    where: { userId: { in: userIds }, createdAt: { gte: startDate, lte: endDate } },
    include: {
      user: { select: { name: true } },
      answers: { 
        where: { OR: [ { question: { includeInReport: true } }, { questionId: null } ] },
        include: { question: { select: { text: true } } }
      }
    },
    orderBy: { createdAt: 'asc' }
  });

  const standaloneAnswers = await prisma.answer.findMany({
    where: {
      userId: { in: userIds },
      checkInId: null,
      createdAt: { gte: startDate, lte: endDate },
      OR: [ { question: { includeInReport: true } }, { questionId: null } ]
    },
    include: {
      user: { select: { name: true } },
      question: { select: { text: true } }
    },
    orderBy: { createdAt: 'asc' }
  });

  const today = toDateStr(new Date(), timezone);
  const safeTasks = project.tasks.map(t => ({
    ...describeTask(t, timezone, today),
    assignee: t.assignee?.name || "Не назначен",
    role: t.assignee?.roles?.map(r => r.name).join(", ") || "Нет роли"
  }));

  const safeCheckIns = checkIns.map(c => ({
    user: c.user.name,
    type: c.type === "MORNING" ? "План на день" : "Итоги дня",
    answers: c.answers.map(a => ({
      question: a.question?.text || "Свободный ответ / Планы",
      answer: a.value
    }))
  }));

  const safeStandaloneAnswers = standaloneAnswers.map(a => ({
    user: a.user?.name || "Неизвестно",
    time: formatInTimeZone(a.createdAt, timezone, 'HH:mm'),
    question: a.question?.text || "Свободный ответ",
    answer: a.value
  }));

  const header = `📅 Период: ${formatInTimeZone(startDate, timezone, 'dd.MM.yyyy')} – ${formatInTimeZone(endDate, timezone, 'dd.MM.yyyy')}\n\n`;

  if (safeTasks.length === 0 && safeCheckIns.length === 0 && safeStandaloneAnswers.length === 0) {
    return `${header}⚠️ В проекте нет активных задач, а за выбранный период нет ни одного ответа — отчёт не сгенерирован, генерировать не из чего.`;
  }

  const prompt = `
    Ты ассистент IT-команды. Составь четкий и лаконичный отчет по проекту "${project.name}" за выбранный период.
    
    📋 Задачи проекта: выполненные за этот период (дата в поле «выполнена») и открытые сейчас:
    ${JSON.stringify(safeTasks, null, 2)}

    💬 Данные из чек-инов:
    ${JSON.stringify(safeCheckIns, null, 2)}
    
    📩 Ответы на опросы (вне чек-инов):
    ${JSON.stringify(safeStandaloneAnswers, null, 2)}
    
    Сделай структуру:
    1. 🎯 Что сделано (задачи в статусе «Выполнена»)
    2. 🔄 В работе и к выполнению
    3. ⛔ Заблокировано (причина и кого ждут) и просрочено (со сроком). Только по списку задач: он показывает положение на сейчас, а препятствия из чек-инов могли уже снять
    4. 👥 Кто чем занимался (краткая сводка по сотрудникам на основе задач, чек-инов и опросов)
    5. 💬 Важные детали из ответов (блокеры, инсайты)
    
    Пиши профессионально, используй эмодзи для списков. Без воды. Не придумывай того, чего нет в JSON, и не упоминай сам JSON и названия его полей. Пустые разделы пропускай.
  `;

  try {
    const result = await model.generateContent(prompt);
    return `${header}${result.response.text()}`;
  } catch (error) {
    console.error("Ошибка генерации отчёта:", error);
    return "Не удалось сгенерировать отчет из-за ошибки сервиса AI.";
  }
}

export async function generateEmployeeReport(userId: string, startDate: Date, endDate: Date, timezone = DEFAULT_TIMEZONE) {
  const model = getGeminiModel({ timeoutMs: REPORT_TIMEOUT_MS });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { tasks: { where: reportTasksWhere(startDate, endDate), include: reportTasksInclude } }
  });
  if (!user) throw new Error("Сотрудник не найден");

  // ИСПОЛЬЗУЕМ СТРОГИЙ ДИАПАЗОН
  const checkIns = await prisma.checkIn.findMany({
    where: { userId: userId, createdAt: { gte: startDate, lte: endDate } },
    include: { 
      answers: { 
        where: { OR: [ { question: { includeInReport: true } }, { questionId: null } ] },
        include: { question: { select: { text: true } } } 
      } 
    },
    orderBy: { createdAt: 'asc' }
  });

  const standaloneAnswers = await prisma.answer.findMany({
    where: {
      userId: userId,
      checkInId: null,
      createdAt: { gte: startDate, lte: endDate },
      OR: [ { question: { includeInReport: true } }, { questionId: null } ]
    },
    include: { question: { select: { text: true } } },
    orderBy: { createdAt: 'asc' }
  });

  const now = new Date();
  const safeTasks = user.tasks.map(t => ({
    ...describeTask(t, timezone, toDateStr(now, timezone)),
    project: t.project?.name ?? "Без проекта"
  }));

  const safeCheckIns = checkIns.map(c => ({
    date: formatInTimeZone(c.createdAt, timezone, 'yyyy-MM-dd'),
    type: c.type === "MORNING" ? "План на день" : "Итоги дня",
    answers: c.answers.map(a => ({
      question: a.question?.text || "Свободный ответ / Итоги",
      answer: a.value
    }))
  }));

  const safeStandaloneAnswers = standaloneAnswers.map(a => ({
    date: formatInTimeZone(a.createdAt, timezone, 'yyyy-MM-dd'),
    time: formatInTimeZone(a.createdAt, timezone, 'HH:mm'),
    question: a.question?.text || "Свободный ответ",
    answer: a.value
  }));

  const header = `📅 Период: ${formatInTimeZone(startDate, timezone, 'dd.MM.yyyy')} – ${formatInTimeZone(endDate, timezone, 'dd.MM.yyyy')}\n🔥 Текущая серия без пропусков: ${await getStreak(user, now)} дней\n\n`;

  if (safeTasks.length === 0 && safeCheckIns.length === 0 && safeStandaloneAnswers.length === 0) {
    return `${header}⚠️ У сотрудника нет активных задач и за выбранный период нет ни одного ответа — отчёт не сгенерирован, генерировать не из чего.`;
  }

  const prompt = `
    Ты ассистент IT-команды. Составь сводный отчет по сотруднику "${user.name}" за выбранный период.
    
    📋 Задачи сотрудника по всем проектам: выполненные за этот период (дата в поле «выполнена») и открытые сейчас:
    ${JSON.stringify(safeTasks, null, 2)}

    💬 Ответы в чек-инах за выбранный период:
    ${JSON.stringify(safeCheckIns, null, 2)}
    
    📩 Ответы на плановые опросы (вне чек-инов):
    ${JSON.stringify(safeStandaloneAnswers, null, 2)}
    
    Сделай структуру:
    1. 🎯 Чем занимался (обзор задач по проектам и их статусы)
    2. 📅 Сводка по ответам (разбей по дням или выдели главные тренды)
    3. ⛔ Блокеры, просроченные задачи и проблемы за период (если были)
    4. 💬 Важные детали
    
    Пиши профессионально, используй эмодзи для списков. Без воды. Если ответов или задач нет — так и напиши. Не упоминай сам JSON и названия его полей.
  `;

  try {
    const result = await model.generateContent(prompt);
    return `${header}${result.response.text()}`;
  } catch (error) {
    console.error("Ошибка генерации отчёта:", error);
    return "Не удалось сгенерировать отчет из-за ошибки сервиса AI.";
  }
}

export async function transcribeAudio(audioBase64: string): Promise<string> {
  const model = getGeminiModel();

  const result = await model.generateContent([
    "Расшифруй это голосовое сообщение в текст на русском языке. Верни ТОЛЬКО расшифрованный текст, без пояснений и кавычек.",
    { inlineData: { data: audioBase64, mimeType: "audio/ogg" } }
  ]);
  
  return result.response.text().trim();
}

export async function analyzeEveningReport(text: string, openTasks: any[], projects: any[]) {
  const model = getGeminiModel({ json: true });

  const safeTasks = openTasks.map(t => ({ id: t.id, title: t.title, project: t.project?.name || "Без проекта" }));
  const safeProjects = projects.map(p => ({ id: p.id, name: p.name }));

  const prompt = `
    Ты ассистент, анализирующий вечерний отчёт сотрудника. 
    Вот что сказал сотрудник: "${text}"
    
    Текущие открытые задачи сотрудника: ${JSON.stringify(safeTasks)}
    Доступные проекты: ${JSON.stringify(safeProjects)}

    Проанализируй текст и сопоставь его с открытыми задачами и проектами. 
    Верни СТРОГИЙ JSON следующей структуры:
    {
      "markDoneIds": ["id задачи", ...], // ID существующих задач, которые он выполнил
      "postponeIds": ["id задачи", ...], // ID существующих задач, которые он не успел/перенес
      "blocked": [{"id": "id задачи", "reason": "Что мешает, кратко"}], // Существующие задачи, которые он не может продолжить из-за внешнего препятствия: ждёт человека, доступ, ответ
      "createNewDone": [{"title": "Название", "projectId": "ID проекта или null"}], // Задачи, которые он сделал сегодня, но их не было в списке
      "createNewOpen": [{"title": "Название", "projectId": "ID проекта или null"}], // Новые задачи на будущее, о которых он упомянул
      "unclearTasks": [{"title": "Название задачи", "reason": "PROJECT"}], // Задачи (новые), для которых ты не смог однозначно определить проект
      "summary": "Краткий общий итог дня текстом (только суть, без перечисления задач)"
    }
    Правила:
    - Сначала всегда пытайся сопоставить сказанное с открытыми задачами по смыслу, а не по точной формулировке. Новую задачу создавай, только если подходящей открытой нет.
    - Не выдумывай ID. Используй только те, что переданы.
    - В blocked помещай задачу, только если сотрудник прямо назвал, что ему мешает. Просто не успел — это postponeIds.
    - Если проект непонятен, помещай новую задачу в unclearTasks с reason="PROJECT", а не в createNewDone/Open.
  `;

  const result = await model.generateContent(prompt);
  return parseModelJson(result.response.text());
}
