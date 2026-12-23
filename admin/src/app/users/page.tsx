import Link from "next/link";
import { getSettings, prisma, type Prisma } from "@standup/shared";
import { BotOff, Check, Hourglass, ListChecks, Settings2, ShieldCheck, UserPlus, UserX } from "lucide-react";
import { deleteUser, disableUser, enableUser, toggleAdmin } from "../../actions/users";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import CopyButton from "../../components/CopyButton";
import DialogButton from "../../components/Dialog";
import HandOverField from "../../components/HandOverField";
import Hint from "../../components/Hint";
import SearchList from "../../components/SearchList";
import UserForm, { NewUsersForm } from "../../components/UserForm";
import { Avatar, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { formatWorkDays } from "../../lib/format";
import { listPeople, type PersonOption } from "../../lib/people";
import { timezoneLabel } from "../../lib/timezones";

export const metadata = { title: "Сотрудники" };

const userInclude = {
  roles: true,
  projects: { where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } },
  // Открытые задачи в проектах: при отключении доступа их нужно кому-то передать
  tasks: { where: { status: { not: "DONE" }, projectId: { not: null } }, select: { id: true } },
  _count: { select: { checkIns: true, tasks: true } },
} satisfies Prisma.UserInclude;

type ListedUser = Prisma.UserGetPayload<{ include: typeof userInclude }>;
type Option = { id: string; name: string };

/** Что нужно окнам каждой строки. */
interface Shared {
  roles: Option[];
  projects: Option[];
  people: PersonOption[];
}

const HELP = [
  { title: "1. Добавь сотрудников", text: "Впиши имена, каждое с новой строки, и сразу отметь проекты и роли. График можно настроить потом." },
  { title: "2. Отправь ссылки-приглашения", text: "Они появятся в начале страницы. Сотрудник открывает свою ссылку, нажимает «Старт» у бота, и его Telegram привязывается к профилю." },
  { title: "3. Поручай задачи", text: "Человеку, который участвует в проекте, можно поручать задачи. Проекты меняются кнопкой «Настроить» или на странице «Проекты»." },
  { title: "Если человек ушёл", text: "Нажми «Настроить» → «Отключить». Он не сможет войти, бот перестанет ему писать, а открытые задачи можно сразу передать другому." },
];

const inviteLink = (token: string) => `https://t.me/${process.env.NEXT_PUBLIC_BOT_USERNAME}?start=${token}`;

export default async function UsersPage() {
  await requireAdmin();
  const [users, roles, projects, people, { timezone }] = await Promise.all([
    prisma.user.findMany({ include: userInclude, orderBy: { name: "asc" } }),
    prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.project.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listPeople(),
    getSettings(),
  ]);
  const invited = users.filter(({ isActive, inviteToken }) => isActive && inviteToken);
  const active = users.filter(({ isActive, inviteToken }) => isActive && !inviteToken);
  const inactive = users.filter(({ isActive }) => !isActive);
  const shared = { roles, projects, people };

  const list = (label: string, group: ListedUser[]) => (
    <SearchList
      label={label}
      emptyText="Никого не нашлось."
      items={group.map((user) => ({
        key: user.id,
        text: [user.name, ...user.roles.map(({ name }) => name), ...user.projects.map(({ name }) => name)].join(" "),
        row: <UserRow user={user} {...shared} />,
      }))}
    />
  );

  return (
    <>
      <PageHeader title="Сотрудники" description="Кто работает в команде, по какому графику и с каким доступом." help={HELP}>
        <DialogButton
          label="Добавить сотрудников"
          icon={<UserPlus />}
          className="btn btn-primary"
          title="Новые сотрудники"
          description="После добавления отправь каждому его ссылку-приглашение."
        >
          <NewUsersForm roles={roles} projects={projects} timezone={timezone} />
        </DialogButton>
      </PageHeader>

      {invited.length > 0 && (
        <section className="mb-10">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              Ждут приглашения
              <span className="font-normal text-muted">{invited.length}</span>
              <Hint about="Ждут приглашения">Отправь каждому его ссылку. Когда человек откроет её и нажмёт «Старт» у бота, он перейдёт в общий список.</Hint>
            </h2>
            {invited.length > 1 && (
              <CopyButton
                text={invited.map(({ name, inviteToken }) => `${name}: ${inviteLink(inviteToken!)}`).join("\n")}
                label="Скопировать все ссылки"
                success="Имена и ссылки скопированы"
                className="btn btn-small btn-secondary"
              />
            )}
          </div>
          {list("Найти среди приглашённых", invited)}
        </section>
      )}

      {active.length > 0 && (
        <section>
          {invited.length > 0 && <h2 className="mb-3 text-lg font-semibold">В команде</h2>}
          {list("Найти по имени, роли или проекту", active)}
        </section>
      )}

      {inactive.length > 0 && (
        <section className="mt-10">
          <h2 className="flex items-center gap-2 mb-3 font-semibold text-muted">
            Без доступа
            <Hint about="Без доступа">Эти люди не могут войти на сайт, и бот им не пишет. Их задачи и отчёты сохранены. Доступ можно вернуть через «Настроить».</Hint>
          </h2>
          {list("Найти среди отключённых", inactive)}
        </section>
      )}
    </>
  );
}

function UserRow({ user, roles, projects, people }: { user: ListedUser } & Shared) {
  const invite = user.inviteToken && user.isActive ? inviteLink(user.inviteToken) : null;
  return (
    <>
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
          {user.isActive && (
            <div className="text-sm text-muted break-words">
              {user.projects.length > 0 ? user.projects.map(({ name }) => name).join(", ") : "Не участвует в проектах"}
            </div>
          )}
        </div>
        {user.isActive && <TelegramState user={user} />}
        <div className="flex gap-2">
          <Link href={`/users/${user.id}/tasks`} className="btn btn-small btn-secondary"><ListChecks />Задачи</Link>
          <DialogButton label="Настроить" icon={<Settings2 />} className="btn btn-small btn-secondary" title={user.name} description="Профиль, график и доступ">
            <UserForm user={pickEditable(user)} roles={roles} projects={projects} />
            <AccessSettings user={user} people={people} />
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
    </>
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
const pickEditable = ({ id, name, roles, projects, timezone, workStart, workEnd, workDays, morningCheckIn }: ListedUser) =>
  ({ id, name, roles: roles.map((role) => ({ id: role.id })), projects, timezone, workStart, workEnd, workDays, morningCheckIn });

function AccessSettings({ user, people }: { user: ListedUser; people: PersonOption[] }) {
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
        text={user.isActive ? "Если человек ушёл из компании. Его открытые задачи можно сразу передать другому." : "Человек снова сможет пользоваться сайтом и ботом."}
      >
        {user.isActive ? (
          <DialogButton label="Отключить" icon={<UserX />} className="btn btn-small btn-danger-quiet" title="Отключить доступ?" description={user.name}>
            <ActionForm action={disableUser} success="Доступ отключён" className="space-y-4">
              <input type="hidden" name="userId" value={user.id} />
              <p>Человек не сможет войти на сайт, и бот перестанет ему писать. Отчёты и выполненные задачи сохранятся, доступ можно вернуть.</p>
              {user.tasks.length > 0 && (
                <HandOverField
                  id={`hand-over-${user.id}`}
                  count={user.tasks.length}
                  people={people}
                  exceptId={user.id}
                  note="Если новый исполнитель не участвует в проекте задачи, он попадёт в его команду."
                />
              )}
              <SubmitButton className="btn btn-danger" icon={<UserX />}>Отключить доступ</SubmitButton>
            </ActionForm>
          </DialogButton>
        ) : (
          <ActionForm action={enableUser} success="Доступ возвращён">
            <input type="hidden" name="userId" value={user.id} />
            <SubmitButton className="btn btn-small btn-secondary" icon={<Check />}>Вернуть</SubmitButton>
          </ActionForm>
        )}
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
