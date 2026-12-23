import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "../components/ui";

export default function NotFound() {
  return (
    <EmptyState icon={SearchX} title="Здесь ничего нет">
      <p>Запись удалили, или у тебя нет к ней доступа.</p>
      <Link href="/my-tasks" className="btn btn-primary mt-5">К моим задачам</Link>
    </EmptyState>
  );
}
