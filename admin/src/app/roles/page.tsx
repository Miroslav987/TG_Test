import { prisma } from "@standup/shared";
import { Pencil, Plus, Tags } from "lucide-react";
import { createRole, deleteRole, updateRole } from "../../actions/roles";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import PeoplePicker from "../../components/PeoplePicker";
import { EmptyState, Field, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { plural } from "../../lib/format";
import { findPeople, type PersonOption } from "../../lib/people";

export const metadata = { title: "Роли" };

const HELP = [
  { title: "Зачем нужны роли", text: "Чтобы бот задавал разным людям разные вопросы. Например, продавцам — о звонках, а разработчикам — о релизах." },
  { title: "Как назначить", text: "Отметь всех нужных людей прямо в окне роли. У одного человека может быть несколько ролей." },
  { title: "Это не права доступа", text: "Роль ничего не открывает и не закрывает. Права администратора дают в «Сотрудниках», а руководителя проекта назначают в «Проектах»." },
];

export default async function RolesPage() {
  await requireAdmin();
  const [roles, people] = await Promise.all([
    prisma.role.findMany({
      include: { users: { select: { id: true, name: true }, orderBy: { name: "asc" } }, _count: { select: { questions: true } } },
      orderBy: { name: "asc" },
    }),
    // Отключённые нужны, пока роль за ними числится: иначе правка молча сняла бы её
    findPeople({ OR: [{ isActive: true }, { roles: { some: {} } }] }),
  ]);
  const activePeople = people.filter(({ isActive }) => isActive);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Роли" description="Группы по специальности, чтобы бот задавал им разные вопросы." help={HELP}>
        <DialogButton label="Новая роль" icon={<Plus />} className="btn btn-primary" title="Новая роль">
          <RoleForm people={activePeople} />
        </DialogButton>
      </PageHeader>

      {roles.length === 0 ? (
        <EmptyState icon={Tags} title="Ролей пока нет">Они нужны, только если бот должен спрашивать разных людей о разном.</EmptyState>
      ) : (
        <ul className="card divide-y">
          {roles.map(({ id, name, users, _count }) => {
            const userIds = users.map((user) => user.id);
            return (
              <li key={id} className="px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="basis-60 grow min-w-0">
                  <div className="font-semibold break-words">{name}</div>
                  <div className="text-sm text-muted break-words">{users.map((user) => user.name).join(", ") || "Никому не назначена"}</div>
                </div>
                <div className="flex items-center gap-2">
                  <DialogButton label="Изменить" icon={<Pencil />} className="btn btn-small btn-secondary" title="Изменить роль">
                    <RoleForm role={{ id, name, userIds }} people={people.filter((person) => person.isActive || userIds.includes(person.id))} />
                  </DialogButton>
                  <ConfirmButton action={deleteRole} fields={{ id }} title={`Удалить роль «${name}»?`} text={describeDeletion(users.length, _count.questions)} success="Роль удалена" />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const describeDeletion = (users: number, questions: number) => [
  users > 0 ? `Её лишатся ${plural(users, "сотрудник", "сотрудника", "сотрудников")}, сами профили не изменятся.` : "Роль никому не назначена.",
  questions > 0 && `Для неё есть ${plural(questions, "вопрос", "вопроса", "вопросов")} бота: их получат только остальные выбранные роли, а если других нет, то никто.`,
].filter(Boolean).join(" ");

function RoleForm({ role, people }: { role?: { id: string; name: string; userIds: string[] }; people: PersonOption[] }) {
  const field = `role-${role?.id ?? "new"}`;
  return (
    <ActionForm action={role ? updateRole : createRole} success={role ? "Роль сохранена" : "Роль создана"} className="space-y-5">
      {role && <input type="hidden" name="id" value={role.id} />}
      <Field label="Название" htmlFor={field}>
        <input id={field} name="name" defaultValue={role?.name} required autoFocus={!role} placeholder="Например: Разработчик" className="field" />
      </Field>
      <PeoplePicker label="У кого эта роль" name="userIds" people={people} defaultSelected={role?.userIds} emptyText="Сотрудников пока нет." />
      <SubmitButton>{role ? "Сохранить" : "Создать роль"}</SubmitButton>
    </ActionForm>
  );
}
