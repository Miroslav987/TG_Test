import { notFound } from "next/navigation";
import { prisma, readableUsersWhere } from "@standup/shared";
import { BackLink, PageHeader } from "../../../components/ui";
import { requireUser } from "../../../lib/auth";
import { formatDateTime } from "../../../lib/format";

export const metadata = { title: "Отчёт" };

/** Один отчёт или план. Сюда ведут ссылки из ответов бота на вопросы о данных. */
export default async function CheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const checkIn = await prisma.checkIn.findFirst({
    // Свой отчёт или отчёт человека, которого видно на дашборде
    where: { id, user: readableUsersWhere(user) },
    include: { user: true, answers: { include: { question: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!checkIn) notFound();

  return (
    <div className="max-w-2xl">
      <BackLink href="/my-tasks">К моим задачам</BackLink>
      <PageHeader
        title={checkIn.type === "MORNING" ? "План на день" : "Итоги дня"}
        description={`${checkIn.user.name}, ${formatDateTime(checkIn.createdAt, checkIn.user.timezone)}`}
      />
      <div className="card p-5 sm:p-6 space-y-5">
        {checkIn.answers.map((answer) => (
          <div key={answer.id}>
            {answer.question && <div className="text-sm font-medium text-muted mb-1">{answer.question.text}</div>}
            <p className="whitespace-pre-wrap break-words">{answer.value}</p>
          </div>
        ))}
        {checkIn.answers.length === 0 && <p className="text-muted">Без текста, только задачи.</p>}
      </div>
    </div>
  );
}
