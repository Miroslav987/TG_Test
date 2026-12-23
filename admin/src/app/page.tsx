import Link from "next/link";
import { prisma, type Prisma } from "@standup/shared";
import { BotOff, Check, Hourglass, ListChecks, Settings2, ShieldCheck, UserPlus, UserX } from "lucide-react";
import { createUser, deleteUser, toggleAdmin, toggleUserStatus } from "../actions/users";
import ActionForm, { SubmitButton } from "../components/ActionForm";
import ConfirmButton from "../components/ConfirmButton";
import CopyButton from "../components/CopyButton";
import DialogButton from "../components/Dialog";
import Hint from "../components/Hint";
import UserForm, { RolesField } from "../components/UserForm";
import { Avatar, Field, PageHeader } from "../components/ui";
import { requireAdmin } from "../lib/auth";
import { formatWorkDays } from "../lib/format";
import { timezoneLabel } from "../lib/timezones";

export const metadata = { title: "Сотрудники" };

const userInclude = { roles: true, _count: { select: { checkIns: true, tasks: true } } } satisfies Prisma.UserInclude;

type ListedUser = Prisma.UserGetPayload<{ include: typeof userInclude }>;
type RoleOption = { id: string; name: string };

const HELP = [
  { title: "1. Добавь сотрудника", text: "Достаточно имени. График и часовой пояс можно настроить потом." },
  { title: "2. Отправь ссылку-приглашение", text: "Она появится в карточке. Сотрудник открывает её, нажимает «Старт» у бота, и его Telegram привязывается к профилю." },
  { title: "3. Включи в проект", text: "На странице «Проекты» нажми «Состав» и добавь человека. После этого ему можно поручать задачи." },
  { title: "Если человек ушёл", text: "Нажми «Настроить» → «Отключить доступ». Он не сможет войти, бот перестанет ему писать, а задачи и отчёты сохранятся." },
];

export default async function UsersPage() {
  await requireAdmin();
  const [users, roles] = await Promise.all([
    prisma.user.findMany({ include: userInclude, orderBy: { name: "asc" } }),
    prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const active = users.filter(({ isActive }) => isActive);
  const inactive = users.filter(({ isActive }) => !isActive);

  return (
    <>
      <PageHeader title="Сотрудники" description="Кто работает в команде, по какому графику и с каким доступом." help={HELP}>
        <DialogButton
          label="Добавить сотрудника"
          icon={<UserPlus />}
          className="btn btn-primary"
          title="Новый сотрудник"
          description="После добавления в карточке появится ссылка-приглашение: отправь её сотруднику."
        >
          <ActionForm action={createUser} success="Сотрудник добавлен. Отправь ему ссылку из карточки" className="space-y-5">
            <Field label="Имя" htmlFor="new-name">
              <input id="new-name" name="name" required autoFocus placeholder="Например: Айгуль Садыкова" className="field" />
            </Field>
            <RolesField roles={roles} />
            <SubmitButton>Добавить</SubmitButton>
          </ActionForm>
        </DialogButton>
      </PageHeader>

      <ul className="card divide-y">
        {active.map((user) => <UserRow key={user.id} user={user} roles={roles} />)}
      </ul>

      {inactive.length > 0 && (
        <section className="mt-10">
          <h2 className="flex items-center gap-2 mb-3 font-semibold text-muted">
            Без доступа
            <Hint about="Без доступа">Эти люди не могут войти на сайт, и бот им не пишет. Их задачи и отчёты сохранены. Доступ можно вернуть через «Настроить».</Hint>
          </h2>
          <ul className="card divide-y">
            {inactive.map((user) => <UserRow key={user.id} user={user} roles={roles} />)}
          </ul>
        </section>
      )}
    </>
  );
}

function UserRow({ user, roles }: { user: ListedUser; roles: RoleOption[] }) {
  const invite = user.inviteToken && user.isActive ? `https://t.me/${process.env.NEXT_PUBLIC_BOT_USERNAME}?start=${user.inviteToken}` : null;
  return (
    <li className="p-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar name={user.name} isMuted={!user.isActive} />
        <div className="min-w-0 basis-52 grow">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold break-words">{user.name}</span>
            {user.isAdmin && <span className="badge bg-brand-soft text-brand-strong"><ShieldCheck />Администратор</span>}
            {user.roles.map(({ id, name }) => <span key={id} className="badge bg-canvas text-muted">{name}</span>)}
          </div>
          <div className="text-sm text-muted mt-0.5">
            {formatWorkDays(user.workDays)}, {user.workStart}–{user.workEnd} · {timezoneLabel(user.timezone)}
          </div>
        </div>
        {user.isActive && <TelegramState user={user} />}
        <div className="flex gap-2">
          <Link href={`/users/${user.id}/tasks`} className="btn btn-small btn-secondary"><ListChecks />Задачи</Link>
          <DialogButton label="Настроить" icon={<Settings2 />} className="btn btn-small btn-secondary" title={user.name} description="Профиль, график и доступ">
            <UserForm user={pickEditable(user)} roles={roles} />
            <AccessSettings user={user} />
          </DialogButton>
        </div>
      </div>
      {invite && (
        <div className="mt-3 sm:ml-14 p-3 rounded-lg bg-warn-soft flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="min-w-0 grow basis-64">
            <div className="font-medium">Отправь сотруднику эту ссылку</div>
            <div className="text-muted break-all select-all">{invite}</div>
          </div>
          <CopyButton text={invite} label="Скопировать ссылку" success="Ссылка скопирована" />
        </div>
      )}
    </li>
  );
}

function TelegramState({ user }: { user: ListedUser }) {
  if (!user.telegramId) return <span className="badge bg-warn-soft text-warn-ink"><Hourglass />Ждём привязки Telegram</span>;
  if (user.botBlockedAt) {
    return (
      <span className="flex items-center gap-1.5">
        <span className="badge bg-blocked-soft text-blocked-ink"><BotOff />Бот заблокирован</span>
        <Hint about="Бот заблокирован">Сотрудник остановил бота, и сообщения до него не доходят. Попроси его снова нажать «Старт» в чате с ботом.</Hint>
      </span>
    );
  }
  return <span className="badge bg-done-soft text-done-ink"><Check />Telegram привязан</span>;
}

/** Только поля формы: остальное, например Telegram ID, в браузер не отдаём. */
const pickEditable = ({ id, name, roles, timezone, workStart, workEnd, workDays, morningCheckIn }: ListedUser) =>
  ({ id, name, roles: roles.map((role) => ({ id: role.id })), timezone, workStart, workEnd, workDays, morningCheckIn });

function AccessSettings({ user }: { user: ListedUser }) {
  const canDelete = user._count.checkIns === 0 && user._count.tasks === 0;
  return (
    <section className="mt-6 pt-5 border-t space-y-4">
      <h3 className="font-semibold">Доступ</h3>
      {user.isActive && (
        <AccessRow
          title={user.isAdmin ? "Администратор" : "Сделать администратором"}
          text="Администратор видит и меняет всё: сотрудников, проекты, вопросы и настройки."
        >
          <ActionForm action={toggleAdmin} success={user.isAdmin ? "Права администратора сняты" : "Права администратора выданы"}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="isAdmin" value={String(user.isAdmin)} />
            <SubmitButton className="btn btn-small btn-secondary" icon={<ShieldCheck />}>{user.isAdmin ? "Забрать права" : "Дать права"}</SubmitButton>
          </ActionForm>
        </AccessRow>
      )}
      <AccessRow
        title={user.isActive ? "Отключить доступ" : "Вернуть доступ"}
        text={user.isActive ? "Человек не сможет войти, бот перестанет ему писать. Задачи и отчёты сохранятся." : "Человек снова сможет пользоваться сайтом и ботом."}
      >
        <ActionForm action={toggleUserStatus} success={user.isActive ? "Доступ отключён" : "Доступ возвращён"}>
          <input type="hidden" name="userId" value={user.id} />
          <input type="hidden" name="isActive" value={String(user.isActive)} />
          <SubmitButton className={`btn btn-small ${user.isActive ? "btn-danger-quiet" : "btn-secondary"}`} icon={user.isActive ? <UserX /> : <Check />}>
            {user.isActive ? "Отключить" : "Вернуть"}
          </SubmitButton>
        </ActionForm>
      </AccessRow>
      {canDelete && (
        <AccessRow title="Удалить профиль" text="Можно, пока у человека нет ни задач, ни отчётов. Подойдёт, если профиль создали по ошибке.">
          <ConfirmButton
            action={deleteUser}
            fields={{ userId: user.id }}
            title={`Удалить профиль «${user.name}»?`}
            text="Вернуть его не получится, ссылка-приглашение перестанет работать."
            success="Профиль удалён"
          />
        </AccessRow>
      )}
    </section>
  );
}

function AccessRow({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="basis-56 grow">
        <div className="font-medium">{title}</div>
        <div className="text-muted">{text}</div>
      </div>
      {children}
    </div>
  );
}
