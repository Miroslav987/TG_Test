"use client";
import { useEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays, ChartColumn, Columns3, FolderKanban, ListChecks, LoaderCircle, LogOut, Menu, MessageCircleQuestionMark, Settings,
  Sparkles, Sun, Tags, Users, type LucideIcon,
} from "lucide-react";
import { Dialog } from "./Dialog";
import { Avatar } from "./ui";

/** Кому видны разделы. Сами права проверяет каждая страница. */
export type Access = "user" | "manager" | "admin";

interface NavLink {
  href: string;
  label: string;
  /** Что здесь делают: видно в меню на телефоне и при наведении. */
  note: string;
  icon: LucideIcon;
}

const GROUPS: { title: string; access: Access[]; links: NavLink[] }[] = [
  {
    title: "Моя работа",
    access: ["user", "manager", "admin"],
    links: [
      { href: "/my-tasks", label: "Мои задачи", note: "Список дел и новые задачи", icon: ListChecks },
      { href: "/board", label: "Доска", note: "Задачи по столбцам статусов", icon: Columns3 },
      { href: "/calendar", label: "Календарь", note: "Кто и когда отсутствует", icon: CalendarDays },
    ],
  },
  {
    title: "Команда",
    access: ["manager", "admin"],
    links: [
      { href: "/daily-reports", label: "Итоги дня", note: "Кто сдал отчёт и где проблемы", icon: Sun },
      { href: "/projects", label: "Проекты", note: "Участники и задачи проектов", icon: FolderKanban },
      { href: "/analytics", label: "Аналитика", note: "Нагрузка, сроки и отчёты", icon: ChartColumn },
      { href: "/reports", label: "ИИ-отчёты", note: "Сводка за неделю или месяц", icon: Sparkles },
    ],
  },
  {
    title: "Управление",
    access: ["admin"],
    links: [
      { href: "/", label: "Сотрудники", note: "Приглашения, график и доступ", icon: Users },
      { href: "/questions", label: "Вопросы бота", note: "Что бот спрашивает у команды", icon: MessageCircleQuestionMark },
      { href: "/roles", label: "Роли", note: "Группы сотрудников для вопросов", icon: Tags },
      { href: "/settings", label: "Настройки", note: "Часовой пояс и сводка дня", icon: Settings },
    ],
  },
];

/** Страницы без меню: вход на сайт и вход из Telegram. */
const BARE_PAGES = ["/login", "/app"];

const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" || pathname.startsWith("/users/") : pathname === href || pathname.startsWith(`${href}/`);

/** Иконка раздела, а пока он загружается — индикатор. */
function NavIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle className={`${className} animate-spin`} /> : <Icon className={className} />;
}

export default function Shell({ user, canLogOut, children }: {
  user: { name: string; access: Access } | null;
  canLogOut: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  useEffect(() => setIsMenuOpen(false), [pathname]);

  if (!user || BARE_PAGES.includes(pathname)) return <main>{children}</main>;

  const groups = GROUPS.filter(({ access }) => access.includes(user.access));
  const [work, team] = groups;
  const tabs = [...work.links, ...(team ? [team.links[0]] : [])];
  const isInTabs = tabs.some(({ href }) => isActive(pathname, href));

  const account = (
    <div className="flex items-center gap-3 min-w-0">
      <Avatar name={user.name} />
      <span className="font-medium truncate">{user.name}</span>
    </div>
  );

  return (
    <div className="lg:pl-60">
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col bg-nav text-white text-sm">
        <div className="px-6 pt-6 pb-5 short:pt-4 short:pb-3 text-lg font-semibold tracking-tight">Standup</div>
        <nav aria-label="Разделы" className="nav-scroll grow overflow-y-auto px-3 pb-3 space-y-6 short:space-y-3">
          {groups.map(({ title, links }) => (
            <div key={title}>
              <div className="px-3 mb-1.5 short:mb-0.5 text-xs text-nav-muted">{title}</div>
              {links.map(({ href, label, note, icon }) => {
                const active = isActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    title={note}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 px-3 py-2 short:py-1 rounded-lg focus-visible:outline-white ${active ? "bg-nav-active font-medium" : "text-[#d5e1e2] hover:bg-nav-active/60 hover:text-white"}`}
                  >
                    <NavIcon icon={icon} className={`size-[18px] shrink-0 ${active ? "text-[#6fd0d3]" : "text-nav-muted"}`} />{label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-3 p-4 short:py-2.5 border-t border-nav-active">
          <Avatar name={user.name} />
          <div className="min-w-0">
            <div className="font-medium truncate" title={user.name}>{user.name}</div>
            {canLogOut && (
              <a href="/api/auth/logout" className="inline-flex items-center gap-1.5 rounded text-nav-muted hover:text-white focus-visible:outline-white">
                <LogOut className="size-3.5" />Выйти
              </a>
            )}
          </div>
        </div>
      </aside>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-6 lg:pt-10 pb-28 lg:pb-16">{children}</main>

      <nav aria-label="Основные разделы" className="lg:hidden fixed z-30 inset-x-0 bottom-0 flex bg-surface border-t pb-[env(safe-area-inset-bottom)]">
        {tabs.map(({ href, label, icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex-1 min-w-0 flex flex-col items-center gap-1 py-2 text-[11px] font-medium ${active ? "text-brand" : "text-muted"}`}
            >
              <NavIcon icon={icon} className="size-[22px]" /><span className="max-w-full truncate px-0.5">{label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setIsMenuOpen(true)}
          className={`flex-1 min-w-0 flex flex-col items-center gap-1 py-2 text-[11px] font-medium ${isInTabs ? "text-muted" : "text-brand"}`}
        >
          <Menu className="size-[22px]" />Меню
        </button>
      </nav>

      {isMenuOpen && (
        <Dialog title="Все разделы" onClose={() => setIsMenuOpen(false)}>
          <nav aria-label="Все разделы" className="space-y-5">
            {groups.map(({ title, links }) => (
              <div key={title}>
                <div className="mb-1 text-xs text-muted">{title}</div>
                {links.map(({ href, label, note, icon }) => {
                  const active = isActive(pathname, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      // Нажали на раздел, который уже открыт: адрес не изменится, поэтому закрываем сами
                      onClick={() => active && setIsMenuOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-3 -mx-2 px-2 py-2 rounded-lg ${active ? "bg-brand-soft" : "hover:bg-canvas"}`}
                    >
                      <NavIcon icon={icon} className="size-5 shrink-0 text-brand" />
                      <span><span className="block font-medium">{label}</span><span className="block text-xs text-muted">{note}</span></span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="mt-5 pt-4 border-t flex items-center justify-between gap-4">
            {account}
            {canLogOut && <a href="/api/auth/logout" className="btn btn-secondary"><LogOut />Выйти</a>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
