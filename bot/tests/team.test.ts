import { Chat, clearDatabase, createUser, FakeTelegram, gemini, prepareDatabase, skip, texts } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fromDateStr, getStreak, prisma, shiftDateStr, toDateStr, type User } from "@standup/shared";

const TZ = "Asia/Bishkek";
const telegram = new FakeTelegram();
const chatOf = (user: { telegramId: bigint | null }) => new Chat(telegram, Number(user.telegramId));
const day = (offset: number) => shiftDateStr(toDateStr(new Date(), TZ), offset);
const sentTo = (user: { telegramId: bigint | null }) =>
  texts(telegram.calls.filter((call) => String(call.payload.chat_id) === String(user.telegramId)));

describe("команда", { skip }, () => {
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
    delete process.env.ADMIN_TELEGRAM_ID;
    await clearDatabase();
  });

  describe("первый админ", () => {
    it("назначается по ADMIN_TELEGRAM_ID, только пока админов нет", async () => {
      process.env.ADMIN_TELEGRAM_ID = "777";
      assert.match(texts(await new Chat(telegram, 778).send("/start")), /нужна ссылка-приглашение/);
      assert.match(texts(await new Chat(telegram, 777).send("/start")), /первый администратор/);
      assert.match(texts(await new Chat(telegram, 777).send("/start")), /С возвращением/);
      process.env.ADMIN_TELEGRAM_ID = "778";
      assert.match(texts(await new Chat(telegram, 778).send("/start")), /нужна ссылка-приглашение/);
      assert.equal(await prisma.user.count({ where: { isAdmin: true } }), 1);
    });
  });

  describe("руководитель проекта", () => {
    const setup = async () => {
      const lead = await createUser({ name: "Лид" });
      const member = await createUser({ name: "Пётр" });
      const outsider = await createUser({ name: "Чужой" });
      const own = await prisma.project.create({
        data: { name: "Свой", managers: { connect: { id: lead.id } }, users: { connect: [{ id: lead.id }, { id: member.id }] } },
      });
      const foreign = await prisma.project.create({ data: { name: "Чужой проект", users: { connect: { id: outsider.id } } } });
      return { lead, member, outsider, own, foreign };
    };

    it("назначает задачи только в своём проекте его участникам", async () => {
      const { lead, member, own } = await setup();
      const chat = chatOf(lead);
      assert.doesNotMatch(JSON.stringify(await chat.send("/assign")), /Чужой проект/);
      const people = JSON.stringify(await chat.click("Свой"));
      assert.match(people, /Пётр/);
      assert.doesNotMatch(people, /Чужой/);
      await chat.click("Пётр");
      await chat.send("Сверстать");
      await chat.click("Без срока");
      const task = await prisma.task.findFirstOrThrow();
      assert.deepEqual([task.projectId, task.assigneeId, task.createdById], [own.id, member.id, lead.id]);
      assert.match(sentTo(member), /От: Лид/);
    });

    it("видит в сводке только своих и управляет только их задачами", async () => {
      const { lead, member, outsider, own, foreign } = await setup();
      const [ownTask, foreignTask] = await Promise.all([
        prisma.task.create({ data: { title: "Своя", assigneeId: member.id, projectId: own.id } }),
        prisma.task.create({ data: { title: "Чужая", assigneeId: outsider.id, projectId: foreign.id } }),
      ]);
      const chat = chatOf(lead);
      const digest = texts(await chat.send("/digest"));
      assert.match(digest, /Пётр/);
      assert.doesNotMatch(digest, /Чужой/);
      assert.match(texts(await chat.press(`tt_${ownTask.id}`)), /Выполнено/);
      assert.match(texts(await chat.press(`tt_${foreignTask.id}`)), /Нет доступа/);
      for (const command of ["/reports", "/newquestion"]) assert.match(texts(await chat.send(command)), /только администраторам/);
    });

    it("архивный проект прав не даёт", async () => {
      const { lead, own } = await setup();
      await prisma.project.update({ where: { id: own.id }, data: { isActive: false } });
      for (const command of ["/assign", "/digest"]) assert.match(texts(await chatOf(lead).send(command)), /⛔/);
    });

    it("узнаёт об отсутствии участника, но без причины", async () => {
      const { lead, member, outsider } = await setup();
      const admin = await createUser({ isAdmin: true });
      const chat = chatOf(member);
      gemini.replies.push({ intent: "NEW_ABSENCE" }, { type: "FULL_DAY", startDate: day(1), endDate: day(1), reason: "к врачу" });
      assert.match(texts(await chat.send("завтра к врачу")), /Правильно понял: на весь день/);
      assert.match(texts(await chat.click("Да")), /Сообщил администраторам и руководителям твоих проектов/);
      assert.match(sentTo(admin), /к врачу/);
      assert.match(sentTo(lead), /Пётр<\/b> указал/);
      assert.doesNotMatch(sentTo(lead), /врачу/);
      assert.equal(sentTo(outsider), "");
    });
  });

  it("при выборе исполнителя видно, что он отсутствует", async () => {
    const admin = await createUser({ isAdmin: true });
    const away = await createUser({ name: "Пётр" });
    await prisma.absence.create({ data: { userId: away.id, type: "RANGE", startDate: fromDateStr(day(0), TZ), endDate: fromDateStr(day(2), TZ) } });
    assert.match(JSON.stringify(await chatOf(admin).send("/assign")), /Пётр \(🏖 до \d\d\.\d\d\.\d{4}\)/);
  });

  describe("план и итог", () => {
    it("план из нескольких задач вечером начинает отчёт, невыполненное не теряется", async () => {
      const user = await createUser();
      const project = await prisma.project.create({ data: { name: "Сайт", users: { connect: { id: user.id } } } });
      for (const title of ["Меню", "Подвал", "Лишняя"]) await prisma.task.create({ data: { title, assigneeId: user.id, projectId: project.id } });
      const chat = chatOf(user);
      await chat.send("/plan");
      await chat.click("Меню");
      await chat.click("Подвал");
      gemini.replies.push("Позвонить клиенту");
      assert.match(JSON.stringify(await chat.voice()), /✅ 🆕 Позвонить клиенту/);
      assert.match(texts(await chat.click("Готово")), /задач: 3/);
      const byTitle = async (title: string) => prisma.task.findFirstOrThrow({ where: { title } });
      assert.deepEqual([(await byTitle("Меню")).status, (await byTitle("Лишняя")).status], ["IN_PROGRESS", "TODO"]);
      assert.equal((await byTitle("Позвонить клиенту")).projectId, project.id);

      await chat.press(`tt_${(await byTitle("Меню")).id}`);
      const evening = texts(await chat.press("start_evening"));
      assert.match(evening, /сделано 1 из 3\n✅ Меню/);
      assert.match(evening, /Остаются открытыми:[^]*Подвал[^]*Позвонить клиенту/);
      assert.doesNotMatch(evening, /Лишняя/);

      gemini.replies.push({ markDoneIds: [(await byTitle("Подвал")).id], postponeIds: [(await byTitle("Лишняя")).id], summary: "Ок" });
      assert.match(texts(await chat.send("подвал готов")), /Закрою существующие задачи:\n[^\n]*Подвал[^]*Остаются открытыми:[^]*Позвонить/);
      await chat.click("Сохранить");
      assert.deepEqual([(await byTitle("Подвал")).status, (await byTitle("Позвонить клиенту")).status], ["DONE", "IN_PROGRESS"]);
    });

    it("отчёт по плану можно сдать одними кнопками", async () => {
      const user = await createUser();
      await prisma.task.create({ data: { title: "Меню", assigneeId: user.id } });
      const chat = chatOf(user);
      await chat.send("/plan");
      assert.match(texts(await chat.click("Готово")), /хотя бы одну/);
      await chat.click("Меню");
      await chat.click("Готово");
      await chat.press("start_evening");
      await chat.click("Выполнить 1");
      assert.match(texts(await chat.click("Сохранить")), /сохранены/);
      assert.equal((await prisma.task.findFirstOrThrow()).status, "DONE");
    });
  });

  describe("серия отчётов", () => {
    const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
    const report = (user: User, ...offsets: number[]) => prisma.checkIn.createMany({
      data: offsets.map((offset) => ({
        userId: user.id, type: "EVENING" as const, createdAt: new Date(fromDateStr(day(offset), TZ).getTime() + 1000),
      })),
    });
    const streak = (user: User) => getStreak(user, new Date());

    it("отпуск и пауза не прерывают, пропуск обнуляет", async () => {
      const user = await createUser({ workDays: EVERY_DAY });
      await report(user, -6, -5, -1);
      assert.equal(await streak(user), 1);
      await prisma.absence.create({ data: { userId: user.id, type: "FULL_DAY", startDate: fromDateStr(day(-4), TZ), endDate: fromDateStr(day(-4), TZ) } });
      await prisma.pause.create({ data: { userId: user.id, startedAt: fromDateStr(day(-3), TZ), endsAt: fromDateStr(day(-2), TZ) } });
      assert.equal(await streak(user), 3);
      const missed = await createUser({ workDays: EVERY_DAY, streakCount: 9 });
      await report(missed, -4, -3);
      assert.equal(await streak(missed), 0);
    });

    it("ранняя отмена паузы сохраняет её историю", async () => {
      const user = await createUser();
      const chat = chatOf(user);
      await chat.send("/pause");
      await chat.send("5");
      await chat.send("/unpause");
      const pause = await prisma.pause.findFirstOrThrow();
      assert.ok(pause.endsAt.getTime() <= Date.now());
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).pausedUntil, null);
    });
  });
});
