import "./globals.css";
import Link from "next/link";
import { isManager } from "@standup/shared";
import { getCurrentUser, getSession } from "../lib/auth";

export const metadata = { title: "Standup" };

const USER_LINKS = [["/my-tasks", "Мои задачи"], ["/board", "Доска"], ["/calendar", "Календарь"]];
const MANAGER_LINKS = [["/daily-reports", "Дашборд"], ["/projects", "Проекты"], ["/analytics", "Аналитика"], ["/reports", "Отчёты"]];
const ADMIN_LINKS = [
  ["/", "Сотрудники"], ["/questions", "Вопросы"], ["/roles", "Роли"], ["/settings", "Настройки"],
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const links = [
    ...USER_LINKS,
    ...(user && isManager(user) ? MANAGER_LINKS : []),
    ...(user?.isAdmin ? ADMIN_LINKS : []),
  ];
  const isWebApp = (await getSession())?.isWebApp;

  return (
    <html lang="ru">
      <body>
        {user && (
          <header className="bg-white shadow-sm mb-8 border-b">
            <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap gap-y-3 justify-between items-center text-sm font-medium text-gray-600">
              <nav className="flex flex-wrap gap-x-5 gap-y-2">
                {links.map(([href, label]) => <Link key={href} href={href} className="hover:text-blue-600">{label}</Link>)}
              </nav>
              <div className="flex items-center gap-4 sm:border-l sm:pl-4">
                <span className="text-gray-900 font-semibold">{user.name}</span>
                {!isWebApp && <a href="/api/auth/logout" className="text-red-600 hover:underline">Выйти</a>}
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
