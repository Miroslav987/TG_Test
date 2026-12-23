import "./globals.css";
import Link from "next/link";
import { isManager } from "@standup/shared";
import { getCurrentUser } from "../lib/auth";

export const metadata = { title: "Standup" };

const ADMIN_LINKS = [
  ["/", "Сотрудники"], ["/daily-reports", "Дашборд"], ["/calendar", "Календарь"], ["/projects", "Проекты"],
  ["/questions", "Вопросы"], ["/reports", "Отчёты"], ["/roles", "Роли"], ["/settings", "Настройки"],
];
const MANAGER_LINKS = [["/daily-reports", "Дашборд"], ["/calendar", "Календарь"], ["/projects", "Проекты"], ["/reports", "Отчёты"]];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const links = !user ? [] : user.isAdmin ? ADMIN_LINKS : isManager(user) ? MANAGER_LINKS : [];

  return (
    <html lang="ru">
      <body>
        {user && (
          <header className="bg-white shadow-sm mb-8 border-b">
            <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap gap-y-3 justify-between items-center text-sm font-medium text-gray-600">
              <nav className="flex flex-wrap gap-x-5 gap-y-2">
                <Link href="/my-tasks" className="hover:text-blue-600">Мои задачи</Link>
                {links.map(([href, label]) => <Link key={href} href={href} className="hover:text-blue-600">{label}</Link>)}
              </nav>
              <div className="flex items-center gap-4 border-l pl-4">
                <span className="text-gray-900 font-semibold">{user.name}</span>
                <a href="/api/auth/logout" className="text-red-600 hover:underline">Выйти</a>
              </div>
            </div>
          </header>
        )}
        <main className={`max-w-5xl mx-auto px-4 ${user ? "pb-12" : ""}`}>
          {children}
        </main>
      </body>
    </html>
  );
}
