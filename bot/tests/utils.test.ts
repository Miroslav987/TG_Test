import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromZonedTime } from "date-fns-tz";
import { escapeHtml, getPeriodStart, nextWorkingDate, shiftDateStr, type Question } from "@standup/shared";
import { normalizeAnalysis } from "../src/services/eveningReport";
import { formatDraft, validateAbsence, type AbsenceDraft } from "../src/utils/absences";
import { parseSimpleDeadline, validateDeadline } from "../src/utils/deadline";
import {
  findCurrentAbsence, getDueSince, isEveningReminderTime, isWorkingTime, normalizeTime,
} from "../src/utils/schedule";
import { joinLines, truncate } from "../src/utils/text";

const TZ = "Asia/Bishkek";
const at = (local: string, timezone = TZ) => fromZonedTime(local, timezone);
const schedule = { timezone: TZ, workStart: "10:00", workEnd: "19:00", workDays: [1, 2, 3, 4, 5] };

describe("время", () => {
  it("приводит время к HH:mm и отклоняет остальное", () => {
    assert.equal(normalizeTime("9:00"), "09:00");
    assert.equal(normalizeTime(" 18.30 "), "18:30");
    for (const bad of ["в 9 утра", "24:00", "9:60", "9", ""]) assert.equal(normalizeTime(bad), null);
  });

  it("начало периода считает в поясе сотрудника", () => {
    const now = new Date("2026-12-22T20:00:00Z"); // в Бишкеке уже среда 23.12, 02:00
    assert.equal(getPeriodStart("today", now, TZ).toISOString(), "2026-12-22T18:00:00.000Z");
    assert.equal(getPeriodStart("week", now, TZ).toISOString(), "2026-12-20T18:00:00.000Z");
    assert.equal(getPeriodStart("month", now, TZ).toISOString(), "2026-11-30T18:00:00.000Z");
    assert.equal(getPeriodStart("today", now, "UTC").toISOString(), "2026-12-22T00:00:00.000Z");
    assert.equal(shiftDateStr("2026-12-31", 1), "2027-01-01");
  });

  it("рабочее время учитывает дни и ночную смену", () => {
    assert.equal(isWorkingTime(schedule, at("2026-12-22T10:00")), true);
    assert.equal(isWorkingTime(schedule, at("2026-12-22T00:01")), false);
    assert.equal(isWorkingTime(schedule, at("2026-12-26T12:00")), false);
    const night = { ...schedule, workStart: "22:00", workEnd: "06:00" };
    assert.equal(isWorkingTime(night, at("2026-12-22T23:00")), true);
    assert.equal(isWorkingTime(night, at("2026-12-22T12:00")), false);
  });

  it("вечернее напоминание наступает и при работе до 23:00 и позже", () => {
    for (const workEnd of ["22:55", "23:00", "23:59"]) {
      assert.equal(isEveningReminderTime({ ...schedule, workEnd }, at("2026-12-22T23:55")), true, workEnd);
    }
    assert.equal(isEveningReminderTime(schedule, at("2026-12-22T19:59")), false);
    assert.equal(isEveningReminderTime(schedule, at("2026-12-22T20:00")), true);
  });
});

describe("расписание вопросов", () => {
  const question = {
    scheduleType: "RECURRING", recurrenceInterval: "DAILY", recurrenceTime: "09:00", createdAt: at("2026-12-01T12:00"),
  } as Question;

  it("отправляет в течение окна, а не в одну минуту", () => {
    assert.equal(getDueSince(question, TZ, at("2026-12-22T08:59")), null);
    assert.ok(getDueSince(question, TZ, at("2026-12-22T09:00")));
    assert.ok(getDueSince(question, TZ, at("2026-12-22T11:59")));
    assert.equal(getDueSince(question, TZ, at("2026-12-22T12:00")), null);
  });

  it("понимает старые записи «9:00» и пропускает нечитаемые", () => {
    assert.ok(getDueSince({ ...question, recurrenceTime: "9:00" }, TZ, at("2026-12-22T09:00")));
    assert.equal(getDueSince({ ...question, recurrenceTime: "утром" }, TZ, at("2026-12-22T09:00")), null);
  });

  it("не отправляет сразу вопрос, созданный позже своего времени", () => {
    assert.equal(getDueSince({ ...question, createdAt: at("2026-12-22T09:30") }, TZ, at("2026-12-22T09:31")), null);
  });

  it("еженедельный вопрос приходит только в свой день", () => {
    const weekly = { ...question, recurrenceInterval: "WEEKLY", recurrenceDay: 2 } as Question;
    assert.ok(getDueSince(weekly, TZ, at("2026-12-22T09:00")));
    assert.equal(getDueSince(weekly, TZ, at("2026-12-23T09:00")), null);
  });

  it("разовый вопрос устаревает через сутки", () => {
    const once = { scheduleType: "EXACT_TIME", exactTime: at("2026-12-22T09:00") } as Question;
    assert.ok(getDueSince(once, TZ, at("2026-12-23T08:59")));
    assert.equal(getDueSince(once, TZ, at("2026-12-23T09:00")), null);
  });
});

describe("отсутствия", () => {
  const today = "2026-12-22";
  const valid = { type: "FULL_DAY", startDate: "2026-12-23", endDate: "2026-12-23" };

  it("подставляет конец и определяет тип по датам", () => {
    const result = validateAbsence({ ...valid, endDate: null }, today);
    assert.ok(result.ok && result.draft.endDate === "2026-12-23" && result.draft.type === "FULL_DAY");
    const range = validateAbsence({ ...valid, endDate: "2026-12-25" }, today);
    assert.ok(range.ok && range.draft.type === "RANGE");
  });

  it("отклоняет некорректный ответ модели", () => {
    for (const bad of [
      null, { error: true }, { ...valid, type: "?" }, { ...valid, startDate: "завтра" },
      { ...valid, startDate: "2027-02-31", endDate: "2027-02-31" }, { ...valid, endDate: "2026-12-22" },
      { ...valid, type: "PARTIAL_HOURS" }, { ...valid, type: "PARTIAL_HOURS", startTime: "16:00", endTime: "14:00" },
    ]) assert.deepEqual(validateAbsence(bad, today), { ok: false, reason: "UNCLEAR" });
  });

  it("прошедшее начало разрешено, только если его не меняли", () => {
    const current: AbsenceDraft = {
      type: "RANGE", startDate: "2026-12-20", endDate: "2026-12-23", startTime: null, endTime: null, reason: null,
    };
    assert.equal(validateAbsence({ ...current, endDate: "2026-12-24" }, today, current).ok, true);
    assert.deepEqual(validateAbsence({ ...current, startDate: "2026-12-19" }, today, current), { ok: false, reason: "PAST" });
    assert.deepEqual(validateAbsence(current, today), { ok: false, reason: "PAST" });
  });

  it("действует только в свои дни по календарю сотрудника", () => {
    const vacation = { type: "RANGE" as const, startDate: at("2027-01-11T00:00"), endDate: at("2027-01-18T00:00") };
    const isAbsent = (local: string) => Boolean(findCurrentAbsence([vacation], TZ, at(local)));
    assert.equal(isAbsent("2026-12-22T12:00"), false);
    assert.equal(isAbsent("2027-01-11T00:00"), true);
    assert.equal(isAbsent("2027-01-18T23:59"), true);
    assert.equal(isAbsent("2027-01-19T00:00"), false);
  });

  it("описывает часы на несколько дней", () => {
    assert.equal(formatDraft({
      type: "PARTIAL_HOURS", startDate: "2026-12-22", endDate: "2026-12-24", startTime: "14:00", endTime: "16:00", reason: null,
    }), "22.12.2026 – 24.12.2026 с 14:00 до 16:00");
  });
});

describe("сроки", () => {
  const today = "2026-12-23";
  const past = { ok: false, reason: "PAST" }, unclear = { ok: false, reason: "UNCLEAR" };
  const on = (date: string) => ({ ok: true, date });

  it("простые записи разбирает без модели", () => {
    assert.deepEqual(parseSimpleDeadline("Завтра", today), on("2026-12-24"));
    assert.deepEqual(parseSimpleDeadline("до 25.12", today), on("2026-12-25"));
    assert.deepEqual(parseSimpleDeadline("1/2/27", today), on("2027-02-01"));
    // Без года — ближайшая такая дата
    assert.deepEqual(parseSimpleDeadline("10.01", today), on("2027-01-10"));
    assert.deepEqual(parseSimpleDeadline("22.12.2026", today), past);
    for (const bad of ["31.02", "45.13", "31.02.2027"]) assert.deepEqual(parseSimpleDeadline(bad, today), unclear, bad);
    assert.equal(parseSimpleDeadline("в пятницу", today), null);
  });

  it("не верит дате от модели на слово", () => {
    assert.deepEqual(validateDeadline(today, today), on(today));
    assert.deepEqual(validateDeadline("2026-12-22", today), past);
    for (const bad of [null, "завтра", "2026-02-30", "2036-01-01", 5]) assert.deepEqual(validateDeadline(bad, today), unclear, String(bad));
  });

  it("следующий рабочий день пропускает выходные и отсутствия", () => {
    const user = { ...schedule, absences: [] };
    assert.equal(nextWorkingDate(user, "2026-12-23"), "2026-12-24");
    assert.equal(nextWorkingDate(user, "2026-12-25"), "2026-12-28"); // пятница → понедельник
    const vacation = { type: "RANGE" as const, startDate: at("2026-12-28T00:00"), endDate: at("2026-12-29T00:00") };
    assert.equal(nextWorkingDate({ ...user, absences: [vacation] }, "2026-12-25"), "2026-12-30");
    assert.equal(nextWorkingDate({ ...user, workDays: [] }, "2026-12-25"), null);
  });
});

describe("тексты и ответы ИИ", () => {
  it("экранирует HTML и ограничивает длину", () => {
    assert.equal(escapeHtml("a<b> & user_id"), "a&lt;b&gt; &amp; user_id");
    assert.equal(truncate("абвгд", 3).length, 3);
    const joined = joinLines(Array.from({ length: 500 }, (_, i) => `строка ${i}`), 1000);
    assert.ok(joined.length <= 1000 && /…и ещё \d+$/.test(joined));
    assert.equal(joinLines(["а", "б"]), "а\nб");
  });

  it("отбрасывает неизвестные ID, чужие проекты и мусор", () => {
    const open = [{ id: "t1", title: "Старая", projectId: "p1" }];
    const analysis = normalizeAnalysis({
      markDoneIds: ["t1", "нет"], postponeIds: ["t1"], summary: null,
      createNewDone: [{ title: "Новая", projectId: "null" }, { title: "Чужая", projectId: "p9" }, { title: "" }, null],
      createNewOpen: "не массив", unclearTasks: [{ title: " Неясная " }],
    }, open, [{ id: "p1" }]);
    assert.deepEqual(analysis, {
      summary: "",
      tasks: [
        { originalId: "t1", action: "DONE", title: "Старая", projectId: "p1" },
        { action: "CREATE_DONE", title: "Новая", projectId: null },
      ],
      unclear: [{ title: "Чужая", action: "CREATE_DONE" }, { title: "Неясная", action: "CREATE_DONE" }],
    });
  });

  it("блокеры: выполненное важнее, препятствие важнее переноса", () => {
    const open = ["t1", "t2", "t3"].map((id) => ({ id, title: id, projectId: null }));
    const { tasks } = normalizeAnalysis({
      markDoneIds: ["t1"], postponeIds: ["t2"],
      blocked: [{ id: "t1", reason: "?" }, { id: "t2", reason: " Жду доступ " }, { id: "t3" }, { id: "нет", reason: "x" }, null],
    }, open, []);
    assert.deepEqual(tasks.map(({ originalId, action, reason }) => [originalId, action, reason]), [
      ["t1", "DONE", undefined], ["t2", "BLOCK", "Жду доступ"], ["t3", "BLOCK", ""],
    ]);
  });
});
