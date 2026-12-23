/** Текст от ИИ: он размечает заголовки, списки и жирный шрифт в Markdown. Остальное показываем как есть. */
export default function ReportText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 leading-relaxed break-words max-w-3xl">
      {text.split("\n").map((line, index) => {
        const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
        if (heading) return <h4 key={index} className="pt-3 font-semibold">{bold(heading[1])}</h4>;
        const item = /^(\s*)[*-]\s+(.*)$/.exec(line);
        if (item) {
          return (
            <div key={index} className="flex gap-2" style={{ paddingLeft: `${Math.min(item[1].length, 8) * 0.4}rem` }}>
              <span aria-hidden className="text-muted">•</span><span className="min-w-0">{bold(item[2])}</span>
            </div>
          );
        }
        return line.trim() ? <p key={index} className="whitespace-pre-wrap">{bold(line)}</p> : null;
      })}
    </div>
  );
}

const bold = (line: string) =>
  line.split(/\*\*(.+?)\*\*/).map((part, index) => (index % 2 ? <b key={index} className="font-semibold">{part}</b> : part));
