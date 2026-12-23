import { clearDatabase, createUser, FakeTelegram, prepareDatabase, skip } from "./support/harness";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  canDeleteTask, createTask, notifyAbsenceSetByAdmin, notifyProjectTeam, notifyTasksHandedOver, prisma, reassignOpenTasks, type User,
} from "@standup/shared";

const telegram = new FakeTelegram();

/** Что бот написал этому человеку. */
const messagesTo = (user: User) =>
  telegram.calls.filter((call) => String(call.payload.chat_id) === String(user.telegramId)).map((call) => call.payload.text as string);

describe("передача задач и сообщения команде", { skip }, () => {
  before(async () => {
    await telegram.start();
    await prepareDatabase();
  });
  after(async () => {
    telegram.stop();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    telegram.calls = [];
    await clearDatabase();
  });

  it("передаёт только открытые задачи и пишет новому исполнителю один раз", async () => {
    const [admin, leaving, heir] = [await createUser({ name: "Админ <А>" }), await createUser(), await createUser()];
    const project = await prisma.project.create({ data: { name: "Сайт" } });
    const add = (title: string, status: "TODO" | "DONE" = "TODO") =>
      createTask({ title, status, projectId: project.id, assigneeId: leaving.id, createdById: admin.id });
    const open = [await add("Макет"), await add("Вёрстка")];
    const done = await add("Домен", "DONE");
    const personal = await createTask({ title: "Личная", assigneeId: leaving.id, createdById: leaving.id });
    await prisma.task.update({ where: { id: open[0].id }, data: { acknowledgedAt: new Date() } });

    const ids = await prisma.$transaction((tx) => reassignOpenTasks({ assigneeId: leaving.id, projectId: project.id }, heir.id, admin.id, tx));
    await notifyTasksHandedOver(ids, admin);
    assert.deepEqual(ids.sort(), open.map(({ id }) => id).sort());
    const assignees = await prisma.task.findMany({ where: { id: { in: [done.id, personal.id] } }, select: { assigneeId: true } });
    assert.ok(assignees.every(({ assigneeId }) => assigneeId === leaving.id));
    // Согласие прежнего исполнителя за нового не считается
    assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: open[0].id } })).acknowledgedAt, null);
    assert.equal(messagesTo(heir).length, 1);
    assert.match(messagesTo(heir)[0], /Админ &lt;А&gt; передал\(а\) тебе задачи \(2\)[^]*Макет[^]*Вёрстка/);
  });

  it("о проекте пишет участникам и руководителям по одному разу, но не тому, кто их добавил", async () => {
    const [admin, lead, member] = [await createUser(), await createUser(), await createUser()];
    await notifyProjectTeam("Сайт", { memberIds: [admin.id, lead.id, member.id], managerIds: [lead.id] }, admin.id);
    assert.equal(messagesTo(admin).length, 0);
    assert.match(messagesTo(lead).join("\n---\n"), /^👔 Теперь ты руководишь[^-]*$/);
    assert.match(messagesTo(member).join("\n---\n"), /^📂 Тебя добавили[^-]*$/);
  });

  it("об общем выходном руководитель узнаёт одним сообщением и только о своих людях", async () => {
    const admin = await createUser({ name: "Админ" });
    const lead = await createUser({ name: "Лид" });
    const [first, second, stranger] = [await createUser({ name: "Анна" }), await createUser({ name: "Борис" }), await createUser({ name: "Чужой" })];
    const connect = [lead, first, second].map(({ id }) => ({ id }));
    for (const name of ["Сайт", "Портал"]) await prisma.project.create({ data: { name, users: { connect }, managers: { connect: { id: lead.id } } } });

    await notifyAbsenceSetByAdmin([admin, first, second, stranger].map(({ id }) => id), admin, "отметил(а) отсутствие: на весь день 01.01.2027.");
    assert.equal(messagesTo(admin).length, 0);
    assert.deepEqual([first, second, stranger].map((user) => messagesTo(user).length), [1, 1, 1]);
    assert.equal(messagesTo(lead).length, 1);
    assert.match(messagesTo(lead)[0], /Кто: Анна, Борис$/);
  });

  it("сотрудник удаляет только задачи, которые поставил себе сам", () => {
    const actor = (id: string, projects: string[] = []) => ({ id, isAdmin: false, managedProjects: projects.map((project) => ({ id: project, name: project })) });
    const task = { assigneeId: "worker", createdById: "lead", projectId: "site" };
    assert.equal(canDeleteTask(actor("worker"), task), false);
    assert.equal(canDeleteTask(actor("worker"), { ...task, createdById: "worker" }), true);
    assert.equal(canDeleteTask(actor("lead", ["site"]), task), true);
    assert.equal(canDeleteTask(actor("lead", ["other"]), task), false);
    assert.equal(canDeleteTask({ ...actor("admin"), isAdmin: true }, task), true);
  });
});
