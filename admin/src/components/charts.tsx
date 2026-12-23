import Link from "next/link";
import { ChevronDown } from "lucide-react";
import Hint from "./Hint";

// Горизонтальные полосы без библиотек: подсказки работают от наведения и от клавиатуры,
// а все числа продублированы в таблице под графиком.

export function StatTile({ label, value, note, hint }: { label: string; value: string; note: string; hint: string }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2 text-sm text-muted">{label}<Hint about={label}>{hint}</Hint></div>
      <div className="text-2xl sm:text-3xl font-semibold mt-2">{value}</div>
      <div className="text-xs text-muted mt-1">{note}</div>
    </div>
  );
}

export function ChartCard({ title, subtitle, legend, columns, rows, emptyText, children }: {
  title: string;
  subtitle: string;
  legend?: readonly { label: string; color: string }[];
  columns: string[];
  rows: (string | number)[][];
  /** Показать вместо графика, если данных нет. */
  emptyText: string | null;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5 min-w-0">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-muted mb-4">{subtitle}</p>
      {emptyText ? <p className="text-sm text-muted">{emptyText}</p> : (
        <>
          {legend && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-muted">
              {legend.map(({ label, color }) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ background: color }} />{label}
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-1">{children}</div>
          <details className="group/table mt-4 text-sm">
            <summary className="inline-flex items-center gap-1 text-muted hover:text-ink">Показать таблицей<ChevronDown className="size-4 group-open/table:rotate-180 transition-transform" /></summary>
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr className="border-b text-muted">
                    {columns.map((column) => <th key={column} scope="col" className="py-1 pr-3 font-medium">{column}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={index} className="border-b last:border-0">
                      {row.map((cell, column) => <td key={column} className="py-1 pr-3 align-top">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export interface Segment {
  label: string;
  color: string;
  value: number;
  /** Что показать в подсказке. */
  text: string;
}

export function BarRow({ name, href, value, segments, max, hasTrack = false }: {
  name: string;
  href?: string;
  value: string;
  segments: Segment[];
  max: number;
  /** Дорожка до 100%: для долей. */
  hasTrack?: boolean;
}) {
  const visible = segments.filter((segment) => segment.value > 0);
  return (
    <div
      tabIndex={0}
      aria-label={`${name}: ${value}`}
      className="group relative grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_4rem] sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] items-center gap-3 py-1.5 rounded hover:bg-sunken focus:bg-sunken"
    >
      {href
        ? <Link href={href} className="text-sm truncate hover:text-brand hover:underline">{name}</Link>
        : <span className="text-sm truncate">{name}</span>}
      <div className={`h-4 rounded-r ${hasTrack && value !== "—" ? "bg-brand-soft" : ""}`}>
        <div className="flex h-full gap-0.5" style={{ width: `${(visible.reduce((sum, segment) => sum + segment.value, 0) / max) * 100}%` }}>
          {visible.map(({ label, color, value: size }) => (
            <div key={label} className="h-full min-w-1 last:rounded-r" style={{ background: color, flex: `${size} 0 0` }} />
          ))}
        </div>
      </div>
      <span className="text-sm whitespace-nowrap">{value}</span>
      {visible.length > 0 && (
        <div className="hidden group-hover:block group-focus:block absolute z-10 left-4 top-full max-w-xs bg-surface border rounded-lg shadow-lg p-2.5 text-xs pointer-events-none">
          <div className="text-muted mb-1 break-words">{name}</div>
          {visible.map(({ label, color, text }) => (
            <div key={label} className="flex items-center gap-2">
              <span className="w-3 h-0.5 shrink-0" style={{ background: color }} />
              <b className="font-semibold break-words">{text}</b>
              <span className="text-muted">{label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
