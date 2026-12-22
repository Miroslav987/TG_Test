import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "./index";
import { DEFAULT_TIMEZONE } from "./dates";
import { getGeminiModel, parseModelJson, REPORT_TIMEOUT_MS } from "./gemini";

export async function generateProjectReport(projectId: string, startDate: Date, endDate: Date, timezone = DEFAULT_TIMEZONE) {
  const model = getGeminiModel({ timeoutMs: REPORT_TIMEOUT_MS });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { 
      users: true,
      tasks: { include: { assignee: { select: { name: true, roles: { select: { name: true } } } } } }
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

  const safeTasks = project.tasks.map(t => ({
    title: t.title,
    status: t.status,
    assignee: t.assignee?.name || "Не назначен",
    role: t.assignee?.roles?.map(r => r.name).join(", ") || "Нет роли"
  }));

  const safeCheckIns = checkIns.map(c => ({
    user: c.user.name,
    type: c.type,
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
    
    📋 Список задач в проекте:
    ${JSON.stringify(safeTasks, null, 2)}

    💬 Данные из чек-инов:
    ${JSON.stringify(safeCheckIns, null, 2)}
    
    📩 Ответы на опросы (вне чек-инов):
    ${JSON.stringify(safeStandaloneAnswers, null, 2)}
    
    Сделай структуру:
    1. 🎯 Что сделано (задачи в статусе DONE)
    2. 🔄 В работе (задачи IN_PROGRESS)
    3. ⛔ Заблокировано (задачи BLOCKED)
    4. 👥 Кто чем занимался (краткая сводка по сотрудникам на основе задач, чек-инов и опросов)
    5. 💬 Важные детали из ответов (блокеры, инсайты)
    
    Пиши профессионально, используй эмодзи для списков. Без воды. Не придумывай того, чего нет в JSON.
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
    include: { tasks: { include: { project: { select: { name: true } } } } }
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

  const safeTasks = user.tasks.map(t => ({
    title: t.title,
    status: t.status,
    project: t.project?.name ?? "Без проекта"
  }));

  const safeCheckIns = checkIns.map(c => ({
    date: formatInTimeZone(c.createdAt, timezone, 'yyyy-MM-dd'),
    type: c.type,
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

  const header = `📅 Период: ${formatInTimeZone(startDate, timezone, 'dd.MM.yyyy')} – ${formatInTimeZone(endDate, timezone, 'dd.MM.yyyy')}\n🔥 Текущая серия без пропусков: ${user.streakCount} дней\n\n`;

  if (safeTasks.length === 0 && safeCheckIns.length === 0 && safeStandaloneAnswers.length === 0) {
    return `${header}⚠️ У сотрудника нет активных задач и за выбранный период нет ни одного ответа — отчёт не сгенерирован, генерировать не из чего.`;
  }

  const prompt = `
    Ты ассистент IT-команды. Составь сводный отчет по сотруднику "${user.name}" за выбранный период.
    
    📋 Текущие задачи сотрудника (по всем проектам):
    ${JSON.stringify(safeTasks, null, 2)}

    💬 Ответы в чек-инах за выбранный период:
    ${JSON.stringify(safeCheckIns, null, 2)}
    
    📩 Ответы на плановые опросы (вне чек-инов):
    ${JSON.stringify(safeStandaloneAnswers, null, 2)}
    
    Сделай структуру:
    1. 🎯 Чем занимался (обзор задач по проектам и их статусы)
    2. 📅 Сводка по ответам (разбей по дням или выдели главные тренды)
    3. ⛔ Блокеры и проблемы за период (если были)
    4. 💬 Важные детали
    
    Пиши профессионально, используй эмодзи для списков. Без воды. Если ответов или задач нет — так и напиши.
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
      "createNewDone": [{"title": "Название", "projectId": "ID проекта или null"}], // Задачи, которые он сделал сегодня, но их не было в списке
      "createNewOpen": [{"title": "Название", "projectId": "ID проекта или null"}], // Новые задачи на будущее, о которых он упомянул
      "unclearTasks": [{"title": "Название задачи", "reason": "PROJECT"}], // Задачи (новые), для которых ты не смог однозначно определить проект
      "summary": "Краткий общий итог дня текстом (только суть, без перечисления задач)"
    }
    Правила:
    - Сначала всегда пытайся сопоставить сказанное с открытыми задачами по смыслу, а не по точной формулировке. Новую задачу создавай, только если подходящей открытой нет.
    - Не выдумывай ID. Используй только те, что переданы.
    - Если проект непонятен, помещай новую задачу в unclearTasks с reason="PROJECT", а не в createNewDone/Open.
  `;

  const result = await model.generateContent(prompt);
  return parseModelJson(result.response.text());
}
