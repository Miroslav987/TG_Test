import Link from "next/link";

// Горизонтальные полосы без библиотек: подсказки работают от наведения и от клавиатуры,
// а все числа продублированы в таблице под графиком.

export function StatTile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4">
      <div className="text-sm text-gray-600">{label}</div>
      <div className="text-2xl font-semibold text-gray-900 mt-1">{value}</div>
      <div className="text-xs text-gray-500 mt-1">{note}</div>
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
    <section className="bg-white border border-gray-200 rounded-lg p-5 min-w-0">
      <h2 className="font-bold text-gray-900">{title}</h2>
      <p className="text-sm text-gray-500 mb-4">{subtitle}</p>
      {emptyText ? <p className="text-sm text-gray-500">{emptyText}</p> : (
        <>
          {legend && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-gray-600">
              {legend.map(({ label, color }) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ background: color }} />{label}
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-1">{children}</div>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-gray-500">Таблица</summary>
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500">
                    {columns.map((column) => <th key={column} scope="col" className="py-1 pr-3 font-medium">{column}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={index} className="border-b border-gray-100">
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
      className="group relative grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] items-center gap-3 py-1.5 rounded hover:bg-gray-50 focus:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      {href
        ? <Link href={href} className="text-sm text-gray-800 truncate hover:text-blue-600">{name}</Link>
        : <span className="text-sm text-gray-800 truncate">{name}</span>}
      <div className={`h-4 rounded-r ${hasTrack && value !== "—" ? "bg-[#cce3fd]" : ""}`}>
        <div className="flex h-full gap-0.5" style={{ width: `${(visible.reduce((sum, segment) => sum + segment.value, 0) / max) * 100}%` }}>
          {visible.map(({ label, color, value: size }) => (
            <div key={label} className="h-full min-w-1 last:rounded-r" style={{ background: color, flex: `${size} 0 0` }} />
          ))}
        </div>
      </div>
      <span className="text-sm text-gray-900 whitespace-nowrap">{value}</span>
      {visible.length > 0 && (
        <div className="hidden group-hover:block group-focus:block absolute z-10 left-4 top-full max-w-xs bg-white border border-gray-200 rounded shadow-lg p-2 text-xs pointer-events-none">
          <div className="text-gray-500 mb-1 break-words">{name}</div>
          {visible.map(({ label, color, text }) => (
            <div key={label} className="flex items-center gap-2">
              <span className="w-3 h-0.5 shrink-0" style={{ background: color }} />
              <b className="font-semibold text-gray-900 break-words">{text}</b>
              <span className="text-gray-500">{label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
