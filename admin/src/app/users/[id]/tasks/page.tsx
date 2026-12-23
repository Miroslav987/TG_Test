import { prisma } from "@standup/shared";
import { notFound } from "next/navigation";
import { requireAdmin } from "../../../../lib/auth";
import TaskListView from "../../../../components/TaskListView";
import { BackLink, PageHeader } from "../../../../components/ui";

export const metadata = { title: "Задачи сотрудника" };

export default async function UserTasksPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, timezone: true }
  });

  if (!user) notFound();

  return (
    <>
      <BackLink href="/">Ко всем сотрудникам</BackLink>
      <PageHeader title={user.name} description="Задачи сотрудника во всех проектах и личные. Статус можно менять прямо здесь." />
      <TaskListView user={user} emptyText="Поручить новую задачу можно на странице «Проекты»." />
    </>
  );
}
