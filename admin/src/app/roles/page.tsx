import { prisma } from "@standup/shared";
import { Pencil, Plus, Tags } from "lucide-react";
import { createRole, deleteRole, updateRole } from "../../actions/roles";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import Hint from "../../components/Hint";
import { EmptyState, Field, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { plural } from "../../lib/format";

export const metadata = { title: "Роли" };

const HELP = [
  { title: "Зачем нужны роли", text: "Чтобы бот задавал разным людям разные вопросы. Например, продавцам — о звонках, а разработчикам — о релизах." },
  { title: "Как назначить", text: "Открой «Сотрудники», нажми «Настроить» у нужного человека и отметь роли. Их может быть несколько." },
  { title: "Это не права доступа", text: "Роль ничего не открывает и не закрывает. Права администратора дают в «Сотрудниках», а руководителя проекта назначают в «Проектах»." },
];

export default async function RolesPage() {
  await requireAdmin();
  const roles = await prisma.role.findMany({ include: { _count: { select: { users: true } } }, orderBy: { name: "asc" } });

  return (
    <div className="max-w-3xl">
      <PageHeader title="Роли" description="Группы по специальности, чтобы бот задавал им разные вопросы." help={HELP}>
        <DialogButton label="Новая роль" icon={<Plus />} className="btn btn-primary" title="Новая роль">
          <ActionForm action={createRole} success="Роль создана" className="space-y-4">
            <Field label="Название" htmlFor="role-name">
              <input id="role-name" name="name" required autoFocus placeholder="Например: Разработчик" className="field" />
            </Field>
            <SubmitButton>Создать роль</SubmitButton>
          </ActionForm>
        </DialogButton>
      </PageHeader>

      {roles.length === 0 ? (
        <EmptyState icon={Tags} title="Ролей пока нет">Они нужны, только если бот должен спрашивать разных людей о разном.</EmptyState>
      ) : (
        <ul className="card divide-y">
          {roles.map(({ id, name, _count }) => (
            <li key={id} className="px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="grow min-w-0">
                <div className="font-semibold break-words">{name}</div>
                <div className="text-sm text-muted">{_count.users > 0 ? plural(_count.users, "сотрудник", "сотрудника", "сотрудников") : "Никому не назначена"}</div>
              </div>
              <div className="flex items-center gap-2">
                <DialogButton label="Переименовать" icon={<Pencil />} className="btn btn-small btn-secondary" title="Переименовать роль">
                  <ActionForm action={updateRole} success="Роль переименована" className="space-y-4">
                    <input type="hidden" name="id" value={id} />
                    <Field label="Название" htmlFor={`role-${id}`}>
                      <input id={`role-${id}`} name="name" defaultValue={name} required className="field" />
                    </Field>
                    <SubmitButton>Сохранить</SubmitButton>
                  </ActionForm>
                </DialogButton>
                {_count.users > 0
                  ? <Hint about="Почему нельзя удалить роль">Роль есть у сотрудников, поэтому удалить её нельзя. Сначала сними её у них через «Сотрудники» → «Настроить».</Hint>
                  : <ConfirmButton action={deleteRole} fields={{ id }} title={`Удалить роль «${name}»?`} text="Вопросы, которые задавались этой роли, станут общими: бот начнёт задавать их всем." success="Роль удалена" />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
