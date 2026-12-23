import { notFound } from "next/navigation";
import { prisma } from "@standup/shared";
import TaskListView from "../../../../components/TaskListView";
import { NewTaskButton } from "../../../../components/TaskForm";
import { BackLink, PageHeader } from "../../../../components/ui";
import { requireAdmin } from "../../../../lib/auth";
import { listTaskProjects } from "../../../../lib/projects";

export const metadata = { title: "Задачи сотрудника" };

export default async function UserTasksPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, timezone: true } });
  if (!user) notFound();
  // Поручить задачу можно только в проекте, где человек участвует
  const projects = (await listTaskProjects(admin)).filter(({ members }) => members.some((member) => member.id === id));

  return (
    <>
      <BackLink href="/users">Ко всем сотрудникам</BackLink>
      <PageHeader title={user.name} description="Задачи сотрудника во всех проектах и личные. Статус можно менять прямо здесь.">
        {projects.length > 0 && <NewTaskButton projects={projects} projectId={projects[0].id} assigneeId={user.id} />}
      </PageHeader>
      <TaskListView
        user={user}
        emptyText={projects.length > 0 ? "Поручи первую кнопкой «Новая задача»." : "Чтобы поручать задачи, добавь человека в проект: «Сотрудники» → «Настроить»."}
      />
    </>
  );
}
