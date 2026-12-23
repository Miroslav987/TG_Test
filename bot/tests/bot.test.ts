import { Chat, clearDatabase, createUser, FakeTelegram, gemini, prepareDatabase, skip, texts } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { audienceInclude, prisma, shiftDateStr, toDateStr, fromDateStr } from "@standup/shared";

const TZ = "Asia/Bishkek";
const telegram = new FakeTelegram();
const chatOf = (user: { telegramId: bigint | null }) => new Chat(telegram, Number(user.telegramId));
const day = (offset: number) => shiftDateStr(toDateStr(new Date(), TZ), offset);

describe("бот", { skip }, () => {
  before(async () => {
    await telegram.start();
    gemini.install();
    await prepareDatabase();
  });
  after(async () => {
    telegram.stop();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    telegram.calls = [];
    telegram.fail = () => undefined;
    gemini.replies = [];
    await clearDatabase();
  });

  describe("доступ", () => {
    it("незнакомцу отвечает про приглашение и не тратит запросы к ИИ", async () => {
      const chat = new Chat(telegram, 999);
      for (const text of ["/unpause", "перенеси отпуск", "/menu"]) assert.match(texts(await chat.send(text)), /приглашение/);
      const [answer] = await chat.press("intent_yes_MODIFY_ABSENCE");
      assert.equal(answer.method, "answerCallbackQuery");
    });

    it("отключённый сотрудник не может пользоваться ботом", async () => {
      const chat = chatOf(await createUser({ isActive: false }));
      assert.match(texts(await chat.send("/menu")), /доступ к боту отключён/);
      assert.match(texts(await chat.send("/start")), /доступ к боту отключён/);
    });

    it("приглашение привязывает Telegram, а чужое приглашение не принимается", async () => {
      const invited = await createUser({ telegramId: null, inviteToken: "one" });
      await createUser({ name: "Пётр", telegramId: null, inviteToken: "two" });
      const chat = new Chat(telegram, 555);
      assert.match(texts(await chat.send("/start one")), /Telegram привязан/);
      assert.match(texts(await chat.send("/start one")), /С возвращением/);
      assert.match(texts(await chat.send("/start two")), /уже привязан к сотруднику/);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: invited.id } })).telegramId, 555n);
      assert.equal(await prisma.user.count({ where: { inviteToken: "two", telegramId: null } }), 1);
    });
  });

  describe("диалоги", () => {
    it("команда и кнопка меню прерывают диалог, ждущий кнопку", async () => {
      const user = await createUser();
      const task = await prisma.task.create({ data: { title: "Задача", assigneeId: user.id } });
      const chat = chatOf(user);
      for (const [text, expected] of [["/menu", /Вот меню/], ["/start", /С возвращением/], ["📋 Мои задачи", /Задача/]] as const) {
        await chat.press(`edit_task_${task.id}`);
        assert.match(texts(await chat.send(text)), expected);
      }
    });

    it("на неподходящий ответ подсказывает, а не молчит", async () => {
      const user = await createUser();
      const task = await prisma.task.create({ data: { title: "Задача", assigneeId: user.id } });
      const chat = chatOf(user);
      await chat.press(`edit_task_${task.id}`);
      assert.match(texts(await chat.send("привет")), /выбери вариант кнопкой/);
      await chat.click("Изменить статус");
      await chat.click("Выполнена");
      assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).status, "DONE");
    });

    it("кнопка отчёта открывает отчёт посреди другого диалога", async () => {
      const chat = chatOf(await createUser());
      await chat.send("/newproject");
      assert.match(texts(await chat.press("start_evening")), /Расскажи голосовым/);
    });

    it("быстрая кнопка срабатывает, не прерывая диалог", async () => {
      const user = await createUser();
      const task = await prisma.task.create({ data: { title: "Задача", assigneeId: user.id } });
      const chat = chatOf(user);
      await chat.send("/newproject");
      await chat.press(`ack_task_${task.id}`);
      assert.ok((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).acknowledgedAt);
      assert.match(texts(await chat.send("Проект А")), /Проект «Проект А» создан/);
    });

    it("диалог продолжается после перезапуска бота", async () => {
      const admin = await createUser({ isAdmin: true });
      const worker = await createUser({ name: "Пётр" });
      const chat = chatOf(admin);
      await chat.send("/assign");
      chat.restart();
      await chat.click("Пётр");
      chat.restart();
      await chat.click("Без проекта");
      chat.restart();
      assert.match(texts(await chat.send("Починить user_id <b>")), /Какой срок/);
      chat.restart();
      assert.match(texts(await chat.click("Без срока")), /успешно назначена на Пётр\.$/);
      assert.equal(await prisma.task.count({ where: { assigneeId: worker.id } }), 1);
      assert.equal(await prisma.botState.count({ where: { key: { startsWith: "conversation:" } } }), 0);
    });

    it("сообщает администратору, что уведомление не дошло", async () => {
      const chat = chatOf(await createUser({ isAdmin: true }));
      const worker = await createUser({ name: "Пётр" });
      telegram.fail = (_, payload) => String(payload.chat_id) === String(worker.telegramId)
        ? { error_code: 403, description: "Forbidden: bot was blocked by the user" } : undefined;
      await chat.send("/assign");
      await chat.click("Пётр");
      await chat.click("Без проекта");
      await chat.send("Задача");
      assert.match(texts(await chat.click("Без срока")), /Уведомление не доставлено/);
    });

    it("ошибка в обработчике не уходит наружу, а пользователь получает ответ", async () => {
      const chat = chatOf(await createUser());
      telegram.fail = (_, payload) => payload.text?.includes("Что я умею") ? { error_code: 400, description: "Bad Request" } : undefined;
      assert.match(texts(await chat.send("❓ Помощь")), /Что-то пошло не так/);
    });

    it("блокировка бота запоминается и снимается при возвращении", async () => {
      const user = await createUser();
      const chat = chatOf(user);
      telegram.fail = () => ({ error_code: 403, description: "Forbidden: bot was blocked by the user" });
      await chat.send("/menu");
      assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).botBlockedAt);
      telegram.fail = () => undefined;
      await chat.send("/menu");
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).botBlockedAt, null);
    });
  });

  describe("опросы", () => {
    const ask = (data: object) =>
      prisma.question.create({ data: { text: "Статус по user_id?", type: "TEXT", scheduleType: "EXACT_TIME", ...data } as any });

    it("сохраняет ответы всех типов", async () => {
      const user = await createUser();
      const chat = chatOf(user);
      const options = ["Да, но *", "Нет"];

      await chat.press(`ans_custom_${(await ask({})).id}`, 50);
      const saved = await chat.send("Всё хорошо");
      assert.match(texts(saved), /Ответ сохранен/);
      assert.ok(saved.some((call) => call.method === "deleteMessage" && call.payload.message_id === 50));

      await chat.press(`ans_custom_${(await ask({ type: "YES_NO" })).id}`);
      await chat.click("Да");
      await chat.press(`ans_custom_${(await ask({ type: "SELECT", options })).id}`);
      await chat.click("Нет");
      await chat.press(`ans_custom_${(await ask({ type: "MULTI_SELECT", options })).id}`);
      await chat.click("Да, но *");
      await chat.click("Нет");
      await chat.click("Готово");
      await chat.press(`ans_custom_${(await ask({ type: "SELECT", options: [] })).id}`);
      await chat.send("Свой вариант");

      const answers = await prisma.answer.findMany({ orderBy: { createdAt: "asc" } });
      assert.deepEqual(answers.map((answer) => answer.value), ["Всё хорошо", "Да", "Нет", "Да, но *, Нет", "Свой вариант"]);
    });

    it("отмена не сохраняет ответ", async () => {
      const chat = chatOf(await createUser());
      await chat.press(`ans_custom_${(await ask({ type: "YES_NO" })).id}`);
      assert.match(texts(await chat.click("Отмена")), /Отменено/);
      assert.equal(await prisma.answer.count(), 0);
    });

    it("создание вопроса проверяет варианты и время", async () => {
      const chat = chatOf(await createUser({ isAdmin: true }));
      await chat.send("/newquestion");
      await chat.send("Как дела?");
      await chat.click("Один вариант");
      assert.match(texts(await chat.send(", ,")), /от 2 до/);
      await chat.send("Хорошо, Плохо");
      await chat.click("Каждый день");
      assert.match(texts(await chat.send("в 9 утра")), /Не понял время/);
      await chat.send("9:00");
      await chat.click("Всем");
      await chat.click("Нет");
      assert.match(texts(await chat.click("Да")), /Вопрос создан/);
      const question = await prisma.question.findFirstOrThrow();
      assert.deepEqual([question.recurrenceTime, question.options], ["09:00", ["Хорошо", "Плохо"]]);
      assert.deepEqual([question.audience, question.remindUntilAnswered, question.includeInReport], ["ALL", false, true]);
    });

    it("вопрос можно адресовать сразу нескольким ролям", async () => {
      await prisma.role.createMany({ data: ["Дизайнер", "Продажи", "Разработчик"].map((name) => ({ name })) });
      const chat = chatOf(await createUser({ isAdmin: true }));
      await chat.send("/newquestion");
      await chat.send("Что блокирует?");
      await chat.click("Текст");
      await chat.click("Сейчас");
      await chat.click("По ролям");
      assert.match(texts(await chat.click("Готово")), /хотя бы один/);
      await chat.click("Дизайнер");
      await chat.click("Разработчик");
      await chat.click("Готово");
      await chat.click("Да");
      assert.match(texts(await chat.click("Да")), /Вопрос создан/);
      const question = await prisma.question.findFirstOrThrow({ include: audienceInclude });
      assert.equal(question.audience, "ROLES");
      assert.deepEqual(question.targetRoles.map(({ name }) => name), ["Дизайнер", "Разработчик"]);
    });
  });

  describe("вечерний отчёт", () => {
    it("переживает спецсимволы, неверный проект и удалённую задачу", async () => {
      const user = await createUser();
      const task = await prisma.task.create({ data: { title: "Старая_задача", assigneeId: user.id } });
      const chat = chatOf(user);
      await chat.press("start_evening");
      gemini.replies.push({
        markDoneIds: [task.id], createNewDone: [{ title: "Починил user_id <script>", projectId: "null" }], summary: "Итог_дня & <b>",
      });
      assert.match(texts(await chat.send("Починил user_id")), /Предварительный итог дня/);
      await prisma.task.delete({ where: { id: task.id } });
      assert.match(texts(await chat.click("Сохранить")), /сохранены/);

      const checkIn = await prisma.checkIn.findFirstOrThrow({ include: { answers: true } });
      assert.equal(checkIn.answers[0].value, "Итог_дня & <b>");
      const [saved] = await prisma.task.findMany();
      assert.deepEqual([saved.title, saved.status, saved.projectId], ["Починил user_id <script>", "DONE", null]);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).streakCount, 1);
    });

    it("принимает голосовое, правки черновика и выбор проекта", async () => {
      const user = await createUser();
      const project = await prisma.project.create({ data: { name: "Сайт", users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      await chat.press("start_evening");
      gemini.replies.push("Сделал дела", {
        createNewDone: [{ title: "Первая" }], createNewOpen: [{ title: "Вторая" }], unclearTasks: [{ title: "Третья" }], summary: "Ок",
      });
      assert.match(texts(await chat.voice()), /Понял: «Сделал дела»/);
      await chat.click("Сайт");
      await chat.click("Удалить 1");
      await chat.click("Выполнить 2");
      await chat.click("Сохранить");
      const tasks = await prisma.task.findMany({ orderBy: { title: "asc" } });
      assert.deepEqual(tasks.map((task) => [task.title, task.status, task.projectId]), [
        ["Вторая", "DONE", null], ["Третья", "DONE", project.id],
      ]);
    });

    it("итоги из свободного текста, смена проекта и дополнение", async () => {
      const user = await createUser();
      const project = await prisma.project.create({ data: { name: "Сайт", users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      gemini.replies.push({ intent: "EVENING_REPORT" }, { createNewDone: [{ title: "Меню" }], summary: "Ок" });
      await chat.send("сегодня сделал меню");
      assert.match(texts(await chat.click("Да")), /Предварительный итог дня/);
      await chat.click("📂 1");
      assert.match(texts(await chat.click("Сайт")), /Меню — Сайт/);
      assert.match(texts(await chat.click("Сохранить")), /сохранены/);
      assert.equal((await prisma.task.findFirstOrThrow()).projectId, project.id);
      assert.match(texts(await chat.send("📝 Итоги дня")), /уже сдавал/);
    });

    it("большой черновик помещается в сообщение", async () => {
      const chat = chatOf(await createUser());
      await chat.press("start_evening");
      gemini.replies.push({ createNewDone: Array.from({ length: 80 }, () => ({ title: "<&>".repeat(200) })), summary: "&".repeat(5000) });
      assert.match(texts(await chat.send("много")), /…и ещё \d+/);
    });

    it("при ошибке ИИ диалог продолжается", async () => {
      const chat = chatOf(await createUser());
      await chat.press("start_evening");
      assert.match(texts(await chat.send("раз")), /ошибка при анализе/);
      gemini.replies.push({ summary: "Ок" });
      assert.match(texts(await chat.send("два")), /Предварительный итог/);
    });
  });

  describe("отсутствия", () => {
    const createAbsence = (userId: string, from: number, to: number) => prisma.absence.create({
      data: { userId, type: "RANGE", startDate: fromDateStr(day(from), TZ), endDate: fromDateStr(day(to), TZ) },
    });

    it("оформление не трогает ручную паузу и переживает неполный ответ ИИ", async () => {
      const pausedUntil = new Date(Date.now() + 1e8);
      const user = await createUser({ pausedUntil });
      const chat = chatOf(user);
      await chat.send("/absence");
      gemini.replies.push({ type: "RANGE", startDate: "скоро", endDate: null });
      assert.match(texts(await chat.send("меня не будет")), /Не разобрал даты/);
      gemini.replies.push({ type: "FULL_DAY", startDate: day(1), endDate: null, reason: "дела" });
      await chat.send("завтра");
      assert.match(texts(await chat.click("Да")), /Записал: на весь день/);
      const absence = await prisma.absence.findFirstOrThrow();
      assert.equal(toDateStr(absence.endDate, TZ), day(1));
      const { pausedUntil: after } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(after?.getTime(), pausedUntil.getTime());
    });

    it("уже начавшееся можно продлить", async () => {
      const user = await createUser();
      const absence = await createAbsence(user.id, -2, 1);
      const chat = chatOf(user);
      gemini.replies.push({ intent: "MODIFY_ABSENCE" });
      await chat.send("продли отпуск на день");
      gemini.replies.push({ type: "RANGE", startDate: day(-2), endDate: day(2) });
      await chat.click("Да");
      assert.match(texts(await chat.click("Изменить")), /Готово/);
      const updated = await prisma.absence.findUniqueOrThrow({ where: { id: absence.id } });
      assert.equal(toDateStr(updated.endDate, TZ), day(2));
    });

    it("при нескольких отсутствиях кнопка «Выбрать это» применяет исходный текст", async () => {
      const user = await createUser();
      await createAbsence(user.id, 1, 2);
      const second = await createAbsence(user.id, 10, 11);
      const chat = chatOf(user);
      gemini.replies.push({ intent: "MODIFY_ABSENCE" });
      await chat.send("сдвинь отпуск");
      await chat.click("Да");
      gemini.replies.push({ type: "RANGE", startDate: day(20), endDate: day(21) });
      await chat.press(`abs_smart_${second.id}`);
      await chat.click("Изменить");
      const updated = await prisma.absence.findUniqueOrThrow({ where: { id: second.id } });
      assert.equal(toDateStr(updated.startDate, TZ), day(20));
    });

    it("перенос на неделю считается без ИИ", async () => {
      const user = await createUser();
      const absence = await createAbsence(user.id, 1, 3);
      const chat = chatOf(user);
      await chat.press(`abs_resched_${absence.id}`);
      await chat.click("+1 неделя");
      await chat.click("Изменить");
      const updated = await prisma.absence.findUniqueOrThrow({ where: { id: absence.id } });
      assert.deepEqual([toDateStr(updated.startDate, TZ), toDateStr(updated.endDate, TZ)], [day(8), day(10)]);
    });

    it("пауза принимает только 1–365 дней", async () => {
      const user = await createUser();
      const chat = chatOf(user);
      await chat.send("/pause");
      for (const bad of ["99999999999", "0", "-3", "три", "366"]) assert.match(texts(await chat.send(bad)), /от 1 до 365/);
      assert.match(texts(await chat.send("3")), /не буду тебя беспокоить/);
      assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).pausedUntil);
    });
  });

  describe("задачи, проекты и отчёты", () => {
    it("длинную задачу просит сократить и не создаёт", async () => {
      const chat = chatOf(await createUser());
      await chat.send("/newtask");
      assert.match(texts(await chat.send("а".repeat(4090))), /Слишком длинно/);
      assert.equal(await prisma.task.count(), 0);
      assert.match(texts(await chat.send("коротко")), /добавлена \(личная\)/);
    });

    it("список задач: закрытие, возврат и удаление с подтверждением", async () => {
      const user = await createUser();
      await prisma.task.createMany({ data: Array.from({ length: 10 }, (_, i) => ({ title: `<${i}>_`.repeat(200), assigneeId: user.id, createdById: user.id })) });
      const chat = chatOf(user);
      const lists = await chat.send("/mytasks");
      assert.equal(lists.length, 2);
      assert.match(texts(lists), /открыто: 10 \(продолжение\)/);

      assert.match(texts(await chat.click("✅ 1.")), /открыто: 9/);
      await chat.click("↩️ 1.");
      assert.equal(await prisma.task.count({ where: { status: "DONE" } }), 0);

      await chat.click("🗑");
      assert.equal(await prisma.task.count(), 10);
      await chat.click("Да, удалить");
      assert.equal(await prisma.task.count(), 9);
      assert.match(texts(await chat.press("delete_task_нет")), /Задача уже удалена/);
    });

    it("чужую задачу нельзя закрыть или удалить", async () => {
      const owner = await createUser();
      const task = await prisma.task.create({ data: { title: "Чужая", assigneeId: owner.id } });
      const chat = chatOf(await createUser());
      assert.match(texts(await chat.press(`tt_${task.id}`)), /Нет доступа/);
      for (const button of ["delete_task", "dtc"]) assert.match(texts(await chat.press(`${button}_${task.id}`)), /поставил не ты/);
      assert.equal(await prisma.task.count({ where: { status: "TODO" } }), 1);
    });

    it("задачу от руководителя исполнитель закрывает, но не удаляет, а руководитель удаляет", async () => {
      const [lead, worker] = [await createUser(), await createUser()];
      const project = await prisma.project.create({
        data: { name: "Сайт", users: { connect: [{ id: lead.id }, { id: worker.id }] }, managers: { connect: { id: lead.id } } },
      });
      const task = await prisma.task.create({
        data: { title: "Поручение", projectId: project.id, assigneeId: worker.id, createdById: lead.id },
      });
      const chat = chatOf(worker);
      const list = JSON.stringify(await chat.send("/mytasks"));
      assert.match(list, new RegExp(`edit_task_${task.id}`));
      assert.doesNotMatch(list, /delete_task_/);

      for (const button of ["delete_task", "dtc"]) assert.match(texts(await chat.press(`${button}_${task.id}`)), /поставил не ты/);
      await chat.press(`tt_${task.id}`);
      assert.equal(await prisma.task.count({ where: { status: "DONE" } }), 1);

      await chatOf(lead).press(`dtc_${task.id}`);
      assert.equal(await prisma.task.count(), 0);
    });

    it("отмена не оставляет проект и пустой чек-ин", async () => {
      const user = await createUser();
      await createUser({ name: "Пётр" });
      await prisma.project.create({ data: { name: "Старый", users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      await chat.send("/newproject");
      await chat.send("Новый");
      await chat.click("Отмена");
      await chat.press("start_morning");
      await chat.click("Отмена");
      assert.equal(await prisma.project.count(), 1);
      assert.equal(await prisma.checkIn.count(), 0);
    });

    it("утренний план сохраняется вместе с чек-ином", async () => {
      const user = await createUser();
      await prisma.project.create({ data: { name: "Сайт", users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      await chat.press("start_morning");
      await chat.send("Сделать меню");
      assert.match(texts(await chat.click("Готово")), /Утренний план сохранен/);
      assert.equal(await prisma.checkIn.count({ where: { type: "MORNING", plannedTasks: { some: { project: { name: "Сайт" } } } } }), 1);
      assert.equal(await prisma.task.count({ where: { status: "IN_PROGRESS" } }), 1);
    });

    it("второй запрос на удаление проекта не роняет бота и не шлёт дубль", async () => {
      const admin = await createUser({ isAdmin: true });
      const project = await prisma.project.create({ data: { name: "A_b <c>" } });
      const chat = chatOf(await createUser());
      const notified = async () => (await chat.press(`reqdel_project_${project.id}`))
        .filter((call) => String(call.payload.chat_id) === String(admin.telegramId)).length;
      assert.equal(await notified(), 1);
      telegram.fail = (method) => method === "editMessageReplyMarkup"
        ? { error_code: 400, description: "Bad Request: message is not modified" } : undefined;
      assert.equal(await notified(), 0);
    });

    it("посторонняя кнопка не считается выбором сотрудника", async () => {
      const chat = chatOf(await createUser({ isAdmin: true }));
      await createUser({ name: "Пётр" });
      await chat.send("/reports");
      assert.match(texts(await chat.press("pick_0", 7)), /неактивна/);
      await chat.click("Пётр");
      assert.match(texts(await chat.click("Сегодня")), /нет активных задач/);
      assert.equal(await prisma.report.count(), 1);
    });

    it("неактуальная кнопка получает ответ", async () => {
      const chat = chatOf(await createUser());
      assert.match(texts(await chat.press("draft_save")), /неактуальна/);
    });
  });
});
