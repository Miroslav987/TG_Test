import { Chat, clearDatabase, createUser, FakeTelegram, gemini, prepareDatabase, skip, texts } from "./support/harness";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
  actorInclude, countReportDays, deadlineFromStr, fromDateStr, getAnalytics, parsePeriod, prisma, resolveCitations, shiftDateStr,
  toDateStr, verifyWebAppInitData, webAppUrl,
} from "@standup/shared";

const TZ = "Asia/Bishkek";
const day = (offset: number) => shiftDateStr(toDateStr(new Date(), TZ), offset);
const HOUR = 3_600_000;

describe("вход из Mini App", () => {
  const TOKEN = "123:TEST";
  const now = new Date("2026-12-23T12:00:00Z");
  const sign = (fields: Record<string, string>, token = TOKEN) => {
    const check = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(check).digest("hex") }).toString();
  };
  const fields = (age = 60, user = '{"id":5000000001,"first_name":"Иван & Ко"}') =>
    ({ query_id: "AA", user, auth_date: String(now.getTime() / 1000 - age), signature: "x_y-z" });

  it("принимает подпись Telegram", () => {
    assert.equal(verifyWebAppInitData(sign(fields()), TOKEN, now), 5000000001n);
  });

  it("отклоняет подделку, старые данные и мусор", () => {
    const valid = sign(fields());
    for (const bad of [
      "", "hash=zz", valid.replace("5000000001", "5000000002"), `${valid}&extra=1`, sign(fields(), "999:OTHER"),
      sign(fields(25 * 3600)), sign(fields(-3600)), sign(fields(60, "не json")), sign(fields(60, '{"id":"1"}')),
      sign({ user: '{"id":1}' }),
    ]) assert.equal(verifyWebAppInitData(bad, TOKEN, now), null, bad);
  });

  it("адрес есть только у HTTPS-сайта", () => {
    process.env.APP_URL = "http://localhost:3000";
    assert.equal(webAppUrl(), null);
    process.env.APP_URL = "https://example.com";
    assert.equal(webAppUrl("/tasks/1?a=b"), "https://example.com/app?to=%2Ftasks%2F1%3Fa%3Db");
    delete process.env.APP_URL;
    assert.equal(webAppUrl(), null);
  });
});

describe("расчёты", () => {
  it("номера источников проверяет код, а не модель", () => {
    const entries = ["а", "б", "в"].map((label) => ({ label, path: null }));
    const { text, sources } = resolveCitations("Сделал макет [3]. Ждал доступ[1, 9]. Выдумка [7].", entries);
    assert.equal(text, "Сделал макет [1]. Ждал доступ [2]. Выдумка.");
    assert.deepEqual(sources.map(({ label }) => label), ["в", "а"]);
  });

  it("период по умолчанию — неделя, слишком длинный обрезается", () => {
    const today = "2026-12-23";
    assert.deepEqual(parsePeriod(null, null, today), { from: "2026-12-17", to: today });
    assert.deepEqual(parsePeriod("2026-12-14", "2026-12-20", today), { from: "2026-12-14", to: "2026-12-20" });
    assert.deepEqual(parsePeriod("2020-01-01", today, today), { from: "2026-09-23", to: today });
    assert.deepEqual(parsePeriod("2026-12-30", "2026-12-20", today), { from: "2026-12-14", to: "2026-12-20" });
  });

  it("в долю отчётов не входят выходные, отсутствия, паузы, сегодня и дни до первого отчёта", () => {
    const user = { timezone: TZ, workDays: [1, 2, 3, 4, 5] };
    const period = { from: "2026-12-07", today: "2026-12-23", firstReport: "2026-12-14" }; // понедельник и среда
    const at = (date: string) => fromDateStr(date, TZ);
    const absence = { type: "FULL_DAY" as const, startDate: at("2026-12-16"), endDate: at("2026-12-16") };
    const pause = { startedAt: at("2026-12-17"), endsAt: at("2026-12-17") };
    // Будни с 14-го по 22-е: 14, 15, 18, 21, 22 (16-е — отсутствие, 17-е — пауза)
    assert.deepEqual(countReportDays(user, new Set(["2026-12-14", "2026-12-18"]), [absence], [pause], period), { expected: 5, submitted: 2 });
    // Отчёт в выходной и сегодняшний отчёт засчитываются
    assert.deepEqual(countReportDays(user, new Set(["2026-12-14", "2026-12-19", "2026-12-23"]), [absence], [pause], period), { expected: 7, submitted: 3 });
    assert.deepEqual(countReportDays(user, new Set(), [], [], { ...period, firstReport: null }), { expected: 0, submitted: 0 });
  });
});

describe("аналитика и вопросы", { skip }, () => {
  const telegram = new FakeTelegram();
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
    gemini.replies = [];
    gemini.prompts = [];
    await clearDatabase();
  });
  afterEach(() => { delete process.env.APP_URL; });

  const setup = async () => {
    const admin = await createUser({ name: "Админ", isAdmin: true });
    const lead = await createUser({ name: "Лид" });
    const azamat = await createUser({ name: "Азамат" });
    const outsider = await createUser({ name: "Посторонний" });
    const connect = (...users: { id: string }[]) => ({ connect: users.map(({ id }) => ({ id })) });
    const site = await prisma.project.create({ data: { name: "Сайт", users: connect(lead, azamat), managers: connect(lead) } });
    const secret = await prisma.project.create({ data: { name: "Секрет", users: connect(outsider, azamat) } });
    const report = await prisma.checkIn.create({
      data: { userId: azamat.id, type: "EVENING", answers: { create: { userId: azamat.id, value: "Чинил оплату" } } },
    });
    await prisma.checkIn.create({
      data: { userId: outsider.id, type: "EVENING", answers: { create: { userId: outsider.id, value: "Чужой отчёт" } } },
    });
    const blocked = await prisma.task.create({ data: { title: "Оплата", status: "BLOCKED", assigneeId: azamat.id, projectId: site.id, deadline: deadlineFromStr(day(-2)) } });
    await prisma.blocker.createMany({ data: [
      { taskId: blocked.id, reason: "Нет ключа", createdAt: new Date(Date.now() - 5 * HOUR) },
      { taskId: blocked.id, reason: "Старое", createdAt: new Date(Date.now() - 30 * HOUR), resolvedAt: new Date(Date.now() - 20 * HOUR) },
    ] });
    await prisma.task.create({ data: { title: "Поздно", status: "DONE", assigneeId: azamat.id, projectId: site.id, deadline: deadlineFromStr(day(-3)), completedAt: new Date() } });
    await prisma.task.create({ data: { title: "Тайна", assigneeId: azamat.id, projectId: secret.id } });
    await prisma.absence.create({ data: { userId: azamat.id, type: "FULL_DAY", startDate: fromDateStr(day(-1), TZ), endDate: fromDateStr(day(-1), TZ), reason: "личное дело" } });
    const actor = (id: string) => prisma.user.findUniqueOrThrow({ where: { id }, include: actorInclude });
    const chat = (user: { telegramId: bigint | null }) => new Chat(telegram, Number(user.telegramId));
    return { admin, lead, azamat, outsider, report, blocked, actor, chat };
  };

  it("аналитика считает только доступное руководителю", async () => {
    const { admin, lead, azamat, actor } = await setup();
    const forLead = await getAnalytics(await actor(lead.id), 30, new Date());
    const row = forLead.workload.find(({ id }) => id === azamat.id);
    assert.deepEqual([row?.todo, row?.blocked, row?.overdue], [0, 1, 1]);
    assert.deepEqual(forLead.workload.map(({ name }) => name).sort(), ["Азамат", "Лид"]);
    assert.deepEqual([forLead.completedLate, forLead.completedWithDeadline, forLead.resolvedBlockers], [1, 1, 1]);
    assert.equal(Math.round(forLead.averageBlockedMs! / HOUR), 10);
    assert.deepEqual(forLead.reports.map(({ name, expected, submitted }) => [name, expected, submitted]), [["Азамат", 1, 1], ["Лид", 0, 0]]);

    const forAdmin = await getAnalytics(await actor(admin.id), 30, new Date());
    assert.equal(forAdmin.workload.find(({ id }) => id === azamat.id)?.todo, 1);
    assert.equal(forAdmin.workload.length, 4);
  });

  it("руководитель получает ответ с источниками, а чужих данных модель не видит", async () => {
    process.env.APP_URL = "https://example.com";
    const { lead, report, chat } = await setup();
    gemini.replies.push(
      { intent: "ASK_DATA" },
      { from: day(-6), to: day(0), people: [0], projects: [], unknownNames: [] },
      { answer: "Чинил оплату [1]. Придумано [99]." },
    );
    const calls = await chat(lead).send("чем занимался Азамат на этой неделе?");
    assert.match(texts(calls), /Чинил оплату \[1\]\. Придумано\.[^]*Источники:\n\[1\] Итоги дня — Азамат/);
    assert.match(JSON.stringify(calls), new RegExp(`https://example.com/app\\?to=%2Fcheck-ins%2F${report.id}`));

    const [, choice, data] = gemini.prompts;
    assert.doesNotMatch(choice, /Посторонний|Секрет/);
    assert.match(data, /Чинил оплату[^]*Отсутствует[^]*Нет ключа/);
    assert.doesNotMatch(data, /Чужой отчёт|Тайна|личное дело/);
  });

  it("админ видит всё, сотрудник — только своё, посторонних имён бот не раскрывает", async () => {
    const { admin, azamat, outsider, chat } = await setup();
    const period = { from: null, to: null, projects: [], unknownNames: [] };
    gemini.replies.push({ ...period, people: [] }, { answer: "Всё [1]" });
    await chat(admin).send("/ask что было?");
    assert.match(gemini.prompts[1], /Чужой отчёт/);
    assert.match(gemini.prompts[1], /Тайна/);
    assert.match(gemini.prompts[1], /личное дело/);

    gemini.prompts = [];
    gemini.replies.push({ ...period, people: [0, 1, 2, 50, "x"] }, { answer: "Своё [1]" });
    await chat(azamat).send("/ask что я делал?");
    assert.doesNotMatch(gemini.prompts.join(), /Посторонний|Чужой отчёт|Админ/);
    assert.match(gemini.prompts[1], /Чинил оплату[^]*личное дело/);

    gemini.replies.push({ ...period, people: [], unknownNames: ["Азамат"] });
    assert.match(texts(await chat(outsider).send("/ask чем занят Азамат?")), /Не нашёл среди доступных тебе[^]*Азамат/);
  });

  it("без вопроса подсказывает, при сбое ИИ отвечает понятно", async () => {
    const { lead, chat } = await setup();
    assert.match(texts(await chat(lead).send("/ask")), /Напиши вопрос после команды/);
    assert.match(texts(await chat(lead).send("/ask кто что делал?")), /Не получилось подготовить ответ/);
  });

  it("кнопка Mini App появляется только при HTTPS", async () => {
    const { admin, lead, chat } = await setup();
    assert.match(texts(await chat(lead).send("/app")), /ещё не настроено/);
    assert.doesNotMatch(JSON.stringify(await chat(lead).send("/digest")), /web_app/);
    process.env.APP_URL = "https://example.com";
    assert.match(JSON.stringify(await chat(lead).send("/app")), /"web_app":\{"url":"https:\/\/example.com\/app\?to=%2Fmy-tasks"/);
    assert.match(JSON.stringify(await chat(lead).send("/digest")), /%2Fdaily-reports/);
    assert.match(JSON.stringify(await chat(admin).send("/digest")), /nudge_[^]*%2Fdaily-reports/);
  });
});
