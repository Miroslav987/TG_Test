import { Chat, clearDatabase, createUser, FakeTelegram, gemini, prepareDatabase, skip, texts } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { deadlineFromStr, deadlineToStr, generateProjectReport, prisma, shiftDateStr, toDateStr, updateTask } from "@standup/shared";

const TZ = "Asia/Bishkek";
const telegram = new FakeTelegram();
const chatOf = (user: { telegramId: bigint | null }) => new Chat(telegram, Number(user.telegramId));
const day = (offset: number) => shiftDateStr(toDateStr(new Date(), TZ), offset);
const sentTo = (user: { telegramId: bigint | null }) =>
  texts(telegram.calls.filter((call) => String(call.payload.chat_id) === String(user.telegramId)));
const only = () => prisma.task.findFirstOrThrow({ include: { events: { orderBy: { createdAt: "asc" } }, blockers: true, comments: true } });

describe("задачи", { skip }, () => {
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

  describe("из свободного текста", () => {
    it("создаётся сразу, со сроком и проектом, и отменяется кнопкой", async () => {
      const user = await createUser();
      const project = await prisma.project.create({ data: { name: "Сайт", users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      gemini.replies.push({ intent: "NEW_TASK", taskTitle: "Сделать макет", projectName: "сайт", deadline: day(3) });
      assert.match(texts(await chat.send("сделать макет для сайта")), /Задача «Сделать макет» добавлена в проект «Сайт»\n📅 Срок/);
      const task = await only();
      assert.deepEqual([task.projectId, deadlineToStr(task.deadline!), task.events[0].type], [project.id, day(3), "CREATED"]);

      assert.match(texts(await chat.click("Отменить")), /отменена/);
      assert.equal(await prisma.task.count(), 0);
      assert.match(texts(await chat.click("Отменить")), /уже удалена/);
    });

    it("непонятный проект уточняет, а прошедший срок отбрасывает", async () => {
      const user = await createUser();
      for (const name of ["Сайт один", "Сайт два"]) await prisma.project.create({ data: { name, users: { connect: { id: user.id } } } });
      const chat = chatOf(user);
      gemini.replies.push({ intent: "NEW_TASK", taskTitle: "Макет", projectName: "Сайт", deadline: day(-3) });
      assert.match(texts(await chat.send("макет для сайта")), /Не нашёл у тебя проект «Сайт»[^]*Для какого проекта/);
      await chat.click("Сайт два");
      const task = await prisma.task.findFirstOrThrow({ include: { project: true } });
      assert.deepEqual([task.title, task.project?.name, task.deadline], ["Макет", "Сайт два", null]);
    });

    it("просмотр не переспрашивает, помощь отвечает, непонятное не путается с помощью", async () => {
      const chat = chatOf(await createUser());
      for (const [intent, expected] of [
        ["MY_TASKS", /нет открытых задач/], ["MY_PROJECTS", /не состоишь/], ["HELP", /Что я умею/], ["UNKNOWN", /Не понял тебя/],
      ] as const) {
        gemini.replies.push({ intent });
        const answer = texts(await chat.send("текст"));
        assert.match(answer, expected);
        assert.doesNotMatch(answer, /Верно\?/);
      }
      assert.match(texts(await chat.send("/help")), /Что я умею/);
    });

    it("чужую или старую задачу кнопкой не отменить", async () => {
      const owner = await createUser();
      const old = await prisma.task.create({
        data: { title: "Старая", assigneeId: owner.id, createdById: owner.id, createdAt: new Date(Date.now() - 2 * 3600_000) },
      });
      const fresh = await prisma.task.create({ data: { title: "Новая", assigneeId: owner.id, createdById: owner.id } });
      assert.match(texts(await chatOf(owner).press(`undo_task_${old.id}`)), /уже нельзя/);
      assert.match(texts(await chatOf(await createUser()).press(`undo_task_${fresh.id}`)), /уже нельзя/);
      assert.equal(await prisma.task.count(), 2);
    });
  });

  describe("сроки", () => {
    it("/newtask выделяет срок из текста, а при сбое ИИ оставляет текст целиком", async () => {
      const chat = chatOf(await createUser());
      await chat.send("/newtask");
      gemini.replies.push({ title: "Сделать макет", deadline: day(2) });
      assert.match(texts(await chat.send("Сделать макет послезавтра")), /«Сделать макет» добавлена[^]*Срок/);
      await prisma.task.deleteMany();
      await chat.send("/newtask");
      await chat.send("Сделать макет завтра");
      const task = await only();
      assert.deepEqual([task.title, task.deadline], ["Сделать макет завтра", null]);
    });

    it("при перегрузке ИИ запрос повторяется, при других ошибках — нет", async () => {
      const chat = chatOf(await createUser());
      gemini.replies.push(503, { intent: "HELP" });
      assert.match(texts(await chat.send("что ты умеешь")), /Что я умею/);
      gemini.replies.push(400, { intent: "HELP" });
      assert.match(texts(await chat.send("что ты умеешь")), /Не понял тебя/);
    });

    it("поручение спрашивает срок, понимает дату текстом и сообщает исполнителю", async () => {
      const admin = await createUser({ isAdmin: true });
      const worker = await createUser({ name: "Пётр" });
      const chat = chatOf(admin);
      await chat.send("/assign");
      await chat.click("Пётр");
      await chat.click("Без проекта");
      await chat.send("Проверить отчёт");
      assert.match(texts(await chat.send("31.02")), /Не разобрал дату[^]*Какой срок/);
      assert.match(texts(await chat.send("завтра")), /успешно назначена на Пётр\. Срок/);
      assert.equal(deadlineToStr((await only()).deadline!), day(1));
      assert.match(sentTo(worker), /назначена новая задача[^]*Срок: \d\d\.\d\d\.\d{4}/);
    });

    it("смена срока сбрасывает отметки о напоминаниях и попадает в журнал", async () => {
      const user = await createUser();
      const { id } = await prisma.task.create({
        data: {
          title: "Задача", assigneeId: user.id, deadline: deadlineFromStr(day(1)),
          deadlineSoonNotifiedAt: new Date(), deadlineDayNotifiedAt: new Date(),
        },
      });
      const chat = chatOf(user);
      await chat.press(`edit_task_${id}`);
      await chat.click("Изменить срок");
      assert.match(texts(await chat.click("Через неделю")), /Срок:/);
      const task = await only();
      assert.deepEqual([task.deadlineSoonNotifiedAt, task.deadlineDayNotifiedAt], [null, null]);
      const [event] = task.events;
      assert.deepEqual([event.type, event.oldValue, event.newValue, event.actorId], ["DEADLINE", day(1), day(7), user.id]);
    });

    it("просроченные стоят в списке первыми", async () => {
      const user = await createUser();
      const [a, b] = await Promise.all(["Альфа", "Бета"].map((name) => prisma.project.create({ data: { name } })));
      await prisma.task.create({ data: { title: "Обычная", assigneeId: user.id, projectId: a.id } });
      await prisma.task.create({ data: { title: "Без срока", assigneeId: user.id, projectId: b.id } });
      await prisma.task.create({ data: { title: "Горит", assigneeId: user.id, projectId: b.id, deadline: deadlineFromStr(day(-1)) } });
      const list = texts(await chatOf(user).send("/mytasks"));
      assert.match(list, /Бета[^]*1\. ⚪ Горит — 🔥 просрочено[^]*2\. ⚪ Без срока[^]*Альфа/);
    });
  });

  describe("блокеры", () => {
    const block = async () => {
      const author = await createUser({ name: "Иван" });
      const helper = await createUser({ name: "Пётр" });
      const { id } = await prisma.task.create({ data: { title: "Деплой <1>", assigneeId: author.id, createdById: author.id } });
      const chat = chatOf(author);
      await chat.press(`edit_task_${id}`);
      await chat.click("Изменить статус");
      await chat.click("Заблокирована");
      await chat.send("Нет доступа к <серверу>");
      return { author, helper, chat, picked: texts(await chat.click("Пётр")) };
    };

    it("помощник узнаёт сразу, отвечает и снимает, автор узнаёт о решении", async () => {
      const { author, helper, picked } = await block();
      assert.match(picked, /Отметил и написал: Пётр/);
      assert.match(sentTo(helper), /Иван<\/b> не может продолжить[^]*Деплой &lt;1&gt;[^]*Нет доступа к &lt;серверу&gt;/);

      const helperChat = chatOf(helper);
      await helperChat.click("Ответить");
      assert.match(texts(await helperChat.send("Дам доступ к обеду")), /Отправил: Иван/);
      assert.match(sentTo(author), /Пётр<\/b> по задаче[^]*Дам доступ к обеду/);
      assert.equal((await only()).comments[0].text, "Дам доступ к обеду");

      telegram.calls = telegram.calls.slice();
      assert.match(texts(await helperChat.click("Препятствие снято")), /снова в работе/);
      assert.match(sentTo(author), /препятствие снято/);
      const task = await only();
      assert.deepEqual([task.status, task.blockers[0].resolvedById], ["IN_PROGRESS", helper.id]);
      assert.match(texts(await helperChat.press(`blk_done_${task.blockers[0].id}`)), /неактуально/);
    });

    it("посторонний не может снять блокер, а выполнение задачи снимает его само", async () => {
      const { author } = await block();
      const { id, blockers } = await only();
      assert.match(texts(await chatOf(await createUser()).press(`blk_done_${blockers[0].id}`)), /Нет доступа/);
      await updateTask(id, { status: "DONE" }, author.id);
      const task = await only();
      assert.ok(task.completedAt && task.blockers[0].resolvedAt);
    });

    it("без помощника блокер тоже сохраняется", async () => {
      const author = await createUser();
      await createUser({ name: "Пётр" });
      const { id } = await prisma.task.create({ data: { title: "Деплой", assigneeId: author.id } });
      const chat = chatOf(author);
      await chat.press(`edit_task_${id}`);
      await chat.click("Изменить статус");
      await chat.click("Заблокирована");
      gemini.replies.push("Жду доступ");
      assert.match(texts(await chat.voice()), /Понял: «Жду доступ»[^]*Кто может помочь/);
      assert.match(texts(await chat.click("Никто")), /увидит руководитель/);
      assert.equal((await only()).blockers[0].reason, "Жду доступ");
    });

    it("вечерний отчёт отмечает блокер и спрашивает, кто поможет", async () => {
      const author = await createUser();
      const helper = await createUser({ name: "Пётр" });
      const { id } = await prisma.task.create({ data: { title: "Деплой", assigneeId: author.id } });
      const chat = chatOf(author);
      await chat.press("start_evening");
      gemini.replies.push({ blocked: [{ id, reason: "Нет доступа" }], summary: "Ок" });
      assert.match(texts(await chat.send("деплой встал, нет доступа")), /Отмечу заблокированными:[^]*Деплой[^]*\(Нет доступа\)/);
      assert.match(texts(await chat.click("Сохранить")), /Кто может помочь с задачей «Деплой»/);
      await chat.click("Пётр");
      assert.match(sentTo(helper), /Нет доступа/);
      const task = await only();
      assert.deepEqual([task.status, task.blockers.length, task.blockers[0].helperId], ["BLOCKED", 1, helper.id]);
      assert.equal(task.events.length, 1);
    });
  });

  describe("история", () => {
    it("автор поручения узнаёт о выполнении один раз", async () => {
      const boss = await createUser({ isAdmin: true });
      const worker = await createUser({ name: "Пётр" });
      const { id } = await prisma.task.create({ data: { title: "Отчёт", assigneeId: worker.id, createdById: boss.id } });
      const chat = chatOf(worker);
      for (let i = 0; i < 3; i++) await chat.press(`tt_${id}`);
      assert.equal(sentTo(boss).match(/выполнено/g)?.length, 1);
      const task = await only();
      assert.deepEqual([task.status, task.events.length], ["DONE", 3]);
    });

    it("правка старой выполненной задачи не возвращает её в свежий отчёт", async () => {
      const project = await prisma.project.create({ data: { name: "Сайт" } });
      const old = new Date(Date.now() - 60 * 86400_000);
      const { id } = await prisma.task.create({
        data: { title: "Давняя", projectId: project.id, status: "DONE", completedAt: old, createdAt: old },
      });
      await updateTask(id, { title: "Давняя, исправлено" }, null);
      assert.equal((await only()).completedAt?.getTime(), old.getTime());
      const weekAgo = new Date(Date.now() - 7 * 86400_000);
      assert.match(await generateProjectReport(project.id, weekAgo, new Date()), /генерировать не из чего/);
    });

    it("комментарий доходит до автора задачи и виден при следующем открытии", async () => {
      const boss = await createUser({ isAdmin: true });
      const worker = await createUser({ name: "Пётр" });
      const { id } = await prisma.task.create({ data: { title: "Отчёт", assigneeId: worker.id, createdById: boss.id } });
      const chat = chatOf(worker);
      await chat.press(`edit_task_${id}`);
      await chat.click("Комментарий");
      await chat.send("Нужны цифры за май");
      assert.match(sentTo(boss), /Нужны цифры за май/);
      assert.match(texts(await chat.press(`edit_task_${id}`)), /💬 Пётр: Нужны цифры за май/);
    });

    it("чужую задачу нельзя ни открыть, ни принять", async () => {
      const { id } = await prisma.task.create({ data: { title: "Секрет", assigneeId: (await createUser()).id } });
      const chat = chatOf(await createUser());
      for (const button of ["edit_task", "task_date", "task_proj", "delete_task", "ack_task"]) {
        assert.doesNotMatch(texts(await chat.press(`${button}_${id}`)), /Секрет/);
      }
      assert.equal((await only()).acknowledgedAt, null);
    });
  });
});
