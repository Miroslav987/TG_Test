import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma, readableUsersWhere } from "@standup/shared";
import { requireUser } from "../../../lib/auth";
import { formatDateTime } from "../../../lib/format";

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
    <div className="bg-white border rounded-lg shadow-sm p-6 max-w-2xl">
      <h1 className="text-2xl font-bold">{checkIn.type === "MORNING" ? "План на день" : "Итоги дня"}</h1>
      <p className="text-sm text-gray-500 mb-4">{checkIn.user.name}, {formatDateTime(checkIn.createdAt, checkIn.user.timezone)}</p>
      <div className="space-y-4 text-sm">
        {checkIn.answers.map((answer) => (
          <div key={answer.id}>
            {answer.question && <div className="font-medium text-gray-600 mb-1">{answer.question.text}</div>}
            <p className="whitespace-pre-wrap">{answer.value}</p>
          </div>
        ))}
        {checkIn.answers.length === 0 && <p className="text-gray-500">Без текста, только задачи.</p>}
      </div>
      <Link href="/my-tasks" className="inline-block mt-6 text-sm text-blue-600 hover:underline">К моим задачам</Link>
    </div>
  );
}
