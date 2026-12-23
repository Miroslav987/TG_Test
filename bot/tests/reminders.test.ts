import { Chat, clearDatabase, createUser, FakeTelegram, prepareDatabase, skip, texts } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fromZonedTime } from "date-fns-tz";
import { Api } from "grammy";
import { deadlineFromStr, fromDateStr, getDaySummary, nudgeMissing, prisma, toDateStr, type User } from "@standup/shared";
import { runSchedulerTick } from "../src/scheduler";

const TZ = "Asia/Bishkek";
const telegram = new FakeTelegram();
const at = (local: string) => fromZonedTime(local, TZ);
const api = () => new Api("123:TEST", { apiRoot: telegram.root });
const asActor = (user: User) => ({ ...user, managedProjects: [] });

/** Проход планировщика. 22.12.2026 — вторник. Возвращает, что получил указанный человек. */
async function tick(local: string, user: User) {
  telegram.calls = [];
  await runSchedulerTick(api(), at(local));
  return texts(telegram.calls.filter((call) => String(call.payload.chat_id) === String(user.telegramId)));
}

describe("напоминания", { skip }, () => {
  before(async () => {
    await telegram.start();
    await prepareDatabase();
  });
  after(async () => {
    telegram.stop();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    telegram.fail = () => undefined;
    await clearDatabase();
  });

  const createTask = (user: User, deadline: string, data = {}) => prisma.task.create({
    data: { title: "Макет", assigneeId: user.id, deadline: deadlineFromStr(deadline), deadlineSetAt: at("2026-12-01T10:00"), ...data },
  });

  describe("сроки", () => {
    it("приходят ровно два: накануне и в день срока, в рабочее время", async () => {
      const user = await createUser();
      await createTask(user, "2026-12-24");
      assert.equal(await tick("2026-12-22T12:00", user), "");
      assert.equal(await tick("2026-12-23T09:59", user), "");
      assert.match(await tick("2026-12-23T10:00", user), /Сроки задач[^]*24\.12\.2026 \(чт\): Макет/);
      assert.equal(await tick("2026-12-23T10:01", user), "");
      assert.match(await tick("2026-12-24T10:00", user), /Сегодня: Макет/);
      assert.equal(await tick("2026-12-24T15:00", user), "");
      assert.equal(await tick("2026-12-25T11:00", user), "");
    });

    it("о сроке в понедельник предупреждает в пятницу, а перед отпуском — в последний рабочий день", async () => {
      const monday = await createUser();
      await createTask(monday, "2026-12-28");
      assert.equal(await tick("2026-12-24T11:00", monday), "");
      assert.match(await tick("2026-12-25T11:00", monday), /28\.12\.2026 \(пн\)/);

      const away = await createUser();
      await createTask(away, "2026-12-25");
      await prisma.absence.create({
        data: { userId: away.id, type: "RANGE", startDate: fromDateStr("2026-12-23", TZ), endDate: fromDateStr("2026-12-27", TZ) },
      });
      assert.match(await tick("2026-12-22T11:00", away), /25\.12\.2026/);
      assert.doesNotMatch(await tick("2026-12-25T11:00", away), /Макет/);
      assert.match(await tick("2026-12-28T11:00", away), /Срок прошёл/);
      assert.equal(await tick("2026-12-29T11:00", away), "");
    });

    it("о только что поставленном сроке не напоминает, после сбоя пробует снова", async () => {
      const user = await createUser();
      await createTask(user, "2026-12-23", { deadlineSetAt: at("2026-12-22T10:30") });
      assert.equal(await tick("2026-12-22T11:00", user), "");
      telegram.fail = () => ({ error_code: 500, description: "Internal" });
      assert.equal(await tick("2026-12-23T11:00", user), "");
      telegram.fail = () => undefined;
      assert.match(await tick("2026-12-23T11:01", user), /Сегодня: Макет/);
    });

    it("выполненная задача молчит", async () => {
      const user = await createUser();
      await createTask(user, "2026-12-22", { status: "DONE" });
      assert.equal(await tick("2026-12-22T11:00", user), "");
    });
  });

  describe("блокеры", () => {
    const createBlocker = async (author: User, helper: User | null) => prisma.blocker.create({
      data: {
        reason: "Нет доступа", createdAt: at("2026-12-22T12:00"), reportedBy: { connect: { id: author.id } },
        ...(helper ? { helper: { connect: { id: helper.id } } } : {}),
        task: { create: { title: "Деплой", status: "BLOCKED", assigneeId: author.id } },
      },
    });

    it("помощнику напоминает раз в рабочий день, пока не решено", async () => {
      const author = await createUser({ name: "Иван" });
      const helper = await createUser();
      const { id } = await createBlocker(author, helper);
      assert.equal(await tick("2026-12-22T18:00", helper), "");
      assert.match(await tick("2026-12-23T10:00", helper), /Иван<\/b> всё ещё ждёт/);
      assert.equal(await tick("2026-12-23T15:00", helper), "");
      assert.equal(await tick("2026-12-26T11:00", helper), "");
      assert.match(await tick("2026-12-28T11:00", helper), /ждёт/);
      await prisma.blocker.update({ where: { id }, data: { resolvedAt: new Date() } });
      assert.equal(await tick("2026-12-29T11:00", helper), "");
    });

    it("если помощника нет или он недоступен, уточняет у автора", async () => {
      const author = await createUser();
      await createBlocker(author, null);
      assert.match(await tick("2026-12-23T10:00", author), /всё ещё мешает/);
      await clearDatabase();
      const other = await createUser();
      await createBlocker(other, await createUser({ botBlockedAt: new Date() }));
      assert.match(await tick("2026-12-23T10:00", other), /всё ещё мешает/);
    });
  });

  describe("сводка дня", () => {
    it("приходит раз в день и раскладывает людей по состояниям", async () => {
      const boss = await createUser({ name: "Босс", isAdmin: true });
      const done = await createUser({ name: "Анна <А>" });
      await createUser({ name: "Борис" });
      const away = await createUser({ name: "Вера" });
      await createUser({ name: "Глеб", workDays: [6, 7] });
      await createUser({ name: "Дина", telegramId: null });
      await createUser({ name: "Ушедший", isActive: false });
      await prisma.checkIn.create({ data: { userId: done.id, type: "EVENING", createdAt: at("2026-12-22T19:00") } });
      await prisma.checkIn.create({ data: { userId: away.id, type: "EVENING", createdAt: at("2026-12-21T19:00") } });
      await prisma.absence.create({
        data: { userId: away.id, type: "FULL_DAY", startDate: fromDateStr("2026-12-22", TZ), endDate: fromDateStr("2026-12-22", TZ), reason: "Личное" },
      });
      await createTask(done, "2026-12-20", { title: "Горит", deadlineDayNotifiedAt: new Date(), deadlineSoonNotifiedAt: new Date() });

      assert.doesNotMatch(await tick("2026-12-22T20:29", boss), /Сводка/);
      const digest = await tick("2026-12-22T20:30", boss);
      assert.match(digest, /Сводка за 22\.12\.2026/);
      assert.match(digest, /Сдали отчёт \(1\):<\/b> Анна &lt;А&gt;\n/);
      assert.match(digest, /Не сдали \(3\):<\/b> Борис, Босс, Дина \(нет связи в Telegram\)/);
      assert.match(digest, /Отсутствуют \(1\):<\/b> Вера \(на весь день 22\.12\.2026\)/);
      assert.match(digest, /Выходной \(1\):<\/b> Глеб/);
      assert.match(digest, /Просрочено \(1\)[^]*Горит — Анна &lt;А&gt;, срок 20\.12\.2026/);
      assert.doesNotMatch(digest, /Ушедший|Личное/);
      assert.doesNotMatch(await tick("2026-12-22T20:31", boss), /Сводка/);
      assert.doesNotMatch(await tick("2026-12-26T20:31", boss), /Сводка/);
    });

    it("итоги прошедшего дня берутся за сам этот день", async () => {
      const boss = await createUser({ isAdmin: true, name: "Босс" });
      const worker = await createUser({ name: "Анна" });
      const paused = await createUser({ name: "Борис" });
      const now = at("2026-12-23T12:00");
      await prisma.checkIn.create({ data: { userId: worker.id, type: "EVENING", createdAt: at("2026-12-21T23:59") } });
      await prisma.pause.create({ data: { userId: paused.id, startedAt: at("2026-12-21T10:00"), endsAt: at("2026-12-21T18:00") } });
      await prisma.absence.create({
        data: { userId: boss.id, type: "FULL_DAY", startDate: fromDateStr("2026-12-22", TZ), endDate: fromDateStr("2026-12-22", TZ) },
      });
      const states = async (date?: string) =>
        (await getDaySummary(asActor(boss), now, date)).people.map(({ user, state }) => `${user.name}: ${state}`);
      assert.deepEqual(await states("2026-12-20"), ["Анна: DAY_OFF", "Борис: DAY_OFF", "Босс: DAY_OFF"]);
      assert.deepEqual(await states("2026-12-21"), ["Анна: SUBMITTED", "Борис: PAUSED", "Босс: MISSING"]);
      assert.deepEqual(await states("2026-12-22"), ["Анна: MISSING", "Борис: MISSING", "Босс: ABSENT"]);
      assert.deepEqual(await states(), ["Анна: MISSING", "Борис: MISSING", "Босс: MISSING"]);
    });

    it("напоминание можно отправить одному человеку", async () => {
      const boss = await createUser({ isAdmin: true });
      const [first, second] = [await createUser(), await createUser()];
      telegram.calls = [];
      assert.equal(await nudgeMissing(asActor(boss), at("2026-12-22T20:40"), first.id), 1);
      assert.deepEqual(telegram.calls.map((call) => String(call.payload.chat_id)), [String(first.telegramId)]);
      // Если человек заблокировал бота, отметка о напоминании не остаётся, а сам он запоминается
      telegram.fail = () => ({ error_code: 403, description: "Forbidden: bot was blocked by the user" });
      assert.equal(await nudgeMissing(asActor(boss), at("2026-12-22T20:41"), second.id), 0);
      const { lastNudgeAt, botBlockedAt } = await prisma.user.findUniqueOrThrow({ where: { id: second.id } });
      assert.ok(lastNudgeAt === null && botBlockedAt !== null);
    });

    it("отключается и переносится в настройках", async () => {
      const boss = await createUser({ isAdmin: true });
      await prisma.settings.create({ data: { digestTime: "18:00", digestEnabled: false } });
      assert.doesNotMatch(await tick("2026-12-22T18:00", boss), /Сводка/);
      await prisma.settings.update({ where: { id: "main" }, data: { digestEnabled: true } });
      assert.match(await tick("2026-12-22T18:01", boss), /Сводка/);
    });

    it("напоминание по кнопке доходит до каждого не больше раза в день", async () => {
      const boss = await createUser({ isAdmin: true });
      const second = await createUser({ isAdmin: true });
      const worker = await createUser();
      await createUser({ botBlockedAt: new Date() });
      const now = at("2026-12-22T20:40");
      telegram.calls = [];
      const counts = await Promise.all([boss, second, boss].map((user) => nudgeMissing(asActor(user), now)));
      // Сотруднику одно сообщение, каждый из руководителей получает своё от другого
      assert.equal(counts.reduce((sum, count) => sum + count, 0), 3);
      assert.equal(telegram.calls.filter((call) => String(call.payload.chat_id) === String(worker.telegramId)).length, 1);
    });

    it("вчерашняя кнопка напоминания не срабатывает, а сводка по команде открывается только руководителю", async () => {
      const boss = new Chat(telegram, Number((await createUser({ isAdmin: true })).telegramId));
      assert.match(texts(await boss.press("nudge_2020-01-01")), /устарела/);
      assert.match(texts(await boss.press(`nudge_${toDateStr(new Date(), TZ)}`)), /Напоминать некому/);
      assert.match(texts(await boss.send("/digest")), /Сводка за/);
      assert.match(texts(await new Chat(telegram, Number((await createUser()).telegramId)).send("/digest")), /доступна администраторам/);
    });
  });

  describe("отсутствие по часам", () => {
    const absent = (user: User, startTime: string, endTime: string) => prisma.absence.create({
      data: { userId: user.id, type: "PARTIAL_HOURS", startDate: fromDateStr("2026-12-22", TZ), endDate: fromDateStr("2026-12-22", TZ), startTime, endTime },
    });
    const ask = () => prisma.question.create({
      data: { text: "Как дела?", type: "TEXT", scheduleType: "RECURRING", recurrenceInterval: "DAILY", recurrenceTime: "15:00", createdAt: at("2026-12-01T00:00") },
    });

    it("опрос приходит после возвращения", async () => {
      const user = await createUser();
      await absent(user, "14:00", "16:00");
      await ask();
      assert.equal(await tick("2026-12-22T15:00", user), "");
      assert.equal(await tick("2026-12-22T15:59", user), "");
      assert.match(await tick("2026-12-22T16:00", user), /Как дела/);
      assert.match(await tick("2026-12-23T15:00", user), /Как дела/);
    });

    it("долгое отсутствие не съедает окно отправки", async () => {
      const user = await createUser();
      await absent(user, "11:00", "19:30");
      await absent(user, "18:00", "19:45");
      await ask();
      assert.equal(await tick("2026-12-22T19:40", user), "");
      assert.match(await tick("2026-12-22T19:45", user), /Как дела/);
    });
  });

  it("утренний план приходит тем, кому включён, и только в рабочее время", async () => {
    const enabled = await createUser({ morningCheckIn: true });
    const other = await createUser();
    assert.equal(await tick("2026-12-22T09:59", enabled), "");
    assert.match(await tick("2026-12-22T10:00", enabled), /Доброе утро/);
    assert.equal(await tick("2026-12-22T10:05", enabled), "");
    assert.equal(await tick("2026-12-23T10:00", other), "");
    assert.doesNotMatch(await tick("2026-12-24T19:00", enabled), /Доброе утро/);
  });
});
