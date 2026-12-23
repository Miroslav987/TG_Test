import Link from "next/link";
import { ArrowLeft, BookOpen, type LucideIcon } from "lucide-react";
import DialogButton from "./Dialog";
import Hint from "./Hint";

export { default as Tabs } from "./Tabs";

// Простые детали страниц без состояния: работают и на сервере, и в браузере

export interface HelpItem {
  title: string;
  text: string;
}

/** Шапка страницы: что это, зачем и кнопка с пояснениями. */
export function PageHeader({ title, description, help, children }: {
  title: string;
  description: React.ReactNode;
  help?: HelpItem[];
  /** Главное действие страницы. */
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 mb-6">
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-2xl sm:text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
        <p className="text-muted mt-1.5">{description}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {help && (
          <DialogButton label="Как это работает" icon={<BookOpen />} title={`${title}: как это работает`}>
            <dl className="space-y-4">
              {help.map((item) => (
                <div key={item.title}>
                  <dt className="font-semibold">{item.title}</dt>
                  <dd className="text-muted mt-0.5">{item.text}</dd>
                </div>
              ))}
            </dl>
          </DialogButton>
        )}
        {children}
      </div>
    </header>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 mb-4 text-sm font-medium text-muted hover:text-brand">
      <ArrowLeft className="size-4" />{children}
    </Link>
  );
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: React.ReactNode }) {
  return (
    <div className="card px-6 py-10 text-center">
      <Icon className="size-8 mx-auto mb-3 text-brand" strokeWidth={1.5} />
      <p className="font-semibold">{title}</p>
      {children && <div className="text-sm text-muted mt-1 max-w-md mx-auto">{children}</div>}
    </div>
  );
}

/** Подпись поля. Подсказка стоит рядом с label, а не внутри: иначе нажатие на неё попадало бы в поле. */
export function Field({ label, htmlFor, hint, note, className, children }: {
  label: string;
  htmlFor: string;
  hint?: React.ReactNode;
  note?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
        {hint && <Hint about={label}>{hint}</Hint>}
      </div>
      {children}
      {note && <p className="text-xs text-muted mt-1.5">{note}</p>}
    </div>
  );
}

export function CheckField({ name, value, label, hint, defaultChecked }: {
  name: string;
  value?: string;
  label: string;
  hint?: React.ReactNode;
  defaultChecked?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2.5 py-1 text-sm">
        <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} />{label}
      </label>
      {hint && <Hint about={label}>{hint}</Hint>}
    </div>
  );
}

export function Avatar({ name, isMuted = false }: { name: string; isMuted?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase()).join("");
  return (
    <span aria-hidden className={`grid place-items-center size-10 shrink-0 rounded-full text-sm font-semibold ${isMuted ? "bg-canvas text-muted" : "bg-brand-soft text-brand-strong"}`}>
      {initials}
    </span>
  );
}
