import { clearDatabase, createUser, FakeTelegram, prepareDatabase, skip } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fromZonedTime } from "date-fns-tz";
import { Api } from "grammy";
import { fromDateStr, prisma, type Prisma } from "@standup/shared";
import { runSchedulerTick } from "../src/scheduler";

const TZ = "Asia/Bishkek";
const telegram = new FakeTelegram();
const at = (local: string) => fromZonedTime(local, TZ);
const blocked = { error_code: 403, description: "Forbidden: bot was blocked by the user" };

/** Проход в указанный момент (вторник 22.12.2026). Возвращает получателей и тексты. */
async function tick(local: string) {
  telegram.calls = [];
  await runSchedulerTick(new Api("123:TEST", { apiRoot: telegram.root }), at(local));
  return telegram.calls.map((call) => ({ to: BigInt(call.payload.chat_id), text: call.payload.text as string }));
}

const createQuestion = (data: Partial<Prisma.QuestionCreateInput> = {}) =>
  prisma.question.create({
    data: {
      text: "Статус по user_id?", type: "TEXT", scheduleType: "RECURRING", recurrenceInterval: "DAILY",
      recurrenceTime: "11:00", createdAt: at("2026-12-01T00:00"), ...data,
    },
  });

describe("планировщик", { skip }, () => {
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

  it("заблокировавший бота не мешает остальным и больше не получает попыток", async () => {
    const first = await createUser();
    const second = await createUser();
    await createQuestion();
    telegram.fail = (_, payload) => BigInt(payload.chat_id) === first.telegramId ? blocked : undefined;
    assert.deepEqual((await tick("2026-12-22T11:00")).map(({ to }) => to), [second.telegramId]);
    assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).botBlockedAt);
    assert.equal(await prisma.questionDelivery.count(), 1);
  });

  it("после временного сбоя отправляет снова, но не дважды", async () => {
    await createUser();
    await createQuestion();
    telegram.fail = () => ({ error_code: 500, description: "Internal" });
    assert.equal((await tick("2026-12-22T11:00")).length, 0);
    assert.equal(await prisma.questionDelivery.count(), 0);
    telegram.fail = () => undefined;
    assert.equal((await tick("2026-12-22T11:01")).length, 1);
    assert.equal((await tick("2026-12-22T11:02")).length, 0);
    assert.equal((await tick("2026-12-23T11:00")).length, 1);
  });

  it("вопрос получают только люди с выбранными ролями или выбранные люди", async () => {
    const [design, sales, dev] = await Promise.all(["Дизайн", "Продажи", "Разработка"].map((name) => prisma.role.create({ data: { name } })));
    const withRole = (id: string) => createUser({ roles: { connect: { id } } });
    const [designer, seller, developer] = [await withRole(design.id), await withRole(sales.id), await withRole(dev.id)];
    const ids = (sent: { to: bigint }[]) => sent.map(({ to }) => to).sort();

    const byRole = await createQuestion({ audience: "ROLES", targetRoles: { connect: [{ id: design.id }, { id: sales.id }] } });
    assert.deepEqual(ids(await tick("2026-12-22T11:00")), [designer.telegramId, seller.telegramId]);
    // Без ролей вопрос не должен стать общим
    await prisma.role.deleteMany({ where: { id: { in: [design.id, sales.id] } } });
    assert.deepEqual(await tick("2026-12-23T11:00"), []);

    await prisma.question.delete({ where: { id: byRole.id } });
    await createQuestion({ audience: "USERS", targetUsers: { connect: [{ id: seller.id }, { id: developer.id }] } });
    assert.deepEqual(ids(await tick("2026-12-24T11:00")), [seller.telegramId, developer.telegramId]);
  });

  it("остановленный вопрос не приходит и не напоминает о себе", async () => {
    await createUser();
    const { id } = await createQuestion({ remindUntilAnswered: true });
    assert.equal((await tick("2026-12-22T11:00")).length, 1);
    await prisma.question.update({ where: { id }, data: { isActive: false } });
    assert.deepEqual(await tick("2026-12-22T14:30"), []);
    assert.deepEqual(await tick("2026-12-23T11:00"), []);
  });

  it("сбой одного вопроса не мешает другому", async () => {
    await createUser();
    await createQuestion({ text: "Сломанный" });
    await createQuestion({ text: "Рабочий" });
    telegram.fail = (_, payload) => payload.text.includes("Сломанный") ? { error_code: 400, description: "Bad Request" } : undefined;
    assert.match((await tick("2026-12-22T11:00"))[0].text, /Рабочий/);
  });

  it("новичок не получает старые разовые опросы", async () => {
    await createUser();
    for (const date of ["2026-12-01", "2026-12-10", "2026-12-22"]) {
      await createQuestion({ text: date, scheduleType: "EXACT_TIME", exactTime: at(`${date}T09:00`), recurrenceTime: null });
    }
    const sent = await tick("2026-12-22T11:00");
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /2026-12-22/);
  });

  it("отсутствие действует только в свои дни и уточняется раз в день в рабочее время", async () => {
    const user = await createUser();
    await createQuestion();
    await prisma.absence.create({
      data: { userId: user.id, type: "RANGE", startDate: fromDateStr("2026-12-23", TZ), endDate: fromDateStr("2026-12-24", TZ) },
    });
    assert.match((await tick("2026-12-22T11:00"))[0].text, /Новый опрос/);
    assert.equal((await tick("2026-12-23T00:00")).length, 0);
    const confirmation = await tick("2026-12-23T11:00");
    assert.equal(confirmation.length, 1);
    assert.match(confirmation[0].text, /всё ещё актуально/);
    assert.equal((await tick("2026-12-23T11:01")).length, 0);
    assert.equal((await tick("2026-12-24T20:30")).length, 0);
    assert.match((await tick("2026-12-25T11:00"))[0].text, /Новый опрос/);
  });

  it("на ручной паузе молчит", async () => {
    await createUser({ pausedUntil: at("2026-12-23T00:00") });
    await createQuestion();
    assert.equal((await tick("2026-12-22T11:00")).length, 0);
  });

  it("напоминает об опросе в рабочее время и не больше трёх раз", async () => {
    await createUser({ workStart: "09:00", workEnd: "23:30" });
    await createQuestion({ scheduleType: "EXACT_TIME", exactTime: at("2026-12-22T09:00"), recurrenceTime: null, remindUntilAnswered: true });
    const reminders = async (local: string) => (await tick(local)).filter(({ text }) => text.includes("Вы не ответили")).length;
    await tick("2026-12-22T09:00");
    assert.equal(await reminders("2026-12-22T11:59"), 0);
    assert.equal(await reminders("2026-12-22T12:00"), 1);
    assert.equal(await reminders("2026-12-22T12:01"), 0);
    assert.equal(await reminders("2026-12-23T03:00"), 0);
    assert.equal(await reminders("2026-12-23T10:00"), 1);
    assert.equal(await reminders("2026-12-23T13:00"), 1);
    assert.equal(await reminders("2026-12-23T16:00"), 0);
  });

  it("вечернее напоминание приходит один раз и только без активности", async () => {
    const idle = await createUser();
    const active = await createUser();
    await prisma.checkIn.create({ data: { userId: active.id, type: "EVENING", createdAt: at("2026-12-22T19:30") } });
    assert.deepEqual((await tick("2026-12-22T20:00")).map(({ to }) => to), [idle.telegramId]);
    assert.equal((await tick("2026-12-22T20:01")).length, 0);
  });

  it("неверный часовой пояс одного сотрудника не мешает другим", async () => {
    await createUser({ timezone: "Нет/Такого" });
    const user = await createUser();
    await createQuestion();
    assert.deepEqual((await tick("2026-12-22T11:00")).map(({ to }) => to), [user.telegramId]);
  });
});
