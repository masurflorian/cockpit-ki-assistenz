import type { ReactNode } from "react";

/** Nur **fett** darstellen (Modelle schreiben das gern); alles andere bleibt einfacher Text. */
function bold(text: string, key: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((piece, i) =>
    // ungerade Teile standen zwischen den Sternchen
    // biome-ignore lint/suspicious/noArrayIndexKey: statische Zerlegung eines Textes
    i % 2 === 1 ? <strong key={`${key}-${i}`}>{piece}</strong> : piece,
  );
}

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "h"; text: string };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

/** Text in Absätze, Aufzählungen (- / * / •), nummerierte Listen und Zwischenüberschriften (#) zerlegen. */
export function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    // Liste in einer Zeile („… - **A:** … - **B:** …“): ab zwei Punkten auf eigene Zeilen
    .flatMap((l) =>
      (l.match(/\s-\s+\*\*/g) ?? []).length >= 2
        ? l.split(/\s-\s+(?=\*\*)/).map((p, i) => (i === 0 ? p : `- ${p}`))
        : [l],
    );
  for (const raw of lines) {
    const last = blocks[blocks.length - 1];
    if (!raw.trim()) {
      blocks.push({ kind: "p", lines: [] });
      continue;
    }
    const b = BULLET.exec(raw);
    const n = b ? null : NUMBER.exec(raw);
    const h = b || n ? null : HEADING.exec(raw);
    if (b || n) {
      const kind = b ? "ul" : "ol";
      const item = ((b ?? n) as RegExpExecArray)[1] ?? "";
      if (last?.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (h) blocks.push({ kind: "h", text: h[1] ?? "" });
    else if (last?.kind === "p") last.lines.push(raw);
    // Einrückung direkt unter einem Listenpunkt gehört noch zu diesem Punkt
    else if ((last?.kind === "ul" || last?.kind === "ol") && /^\s{2,}/.test(raw))
      last.items[last.items.length - 1] += ` ${raw.trim()}`;
    else blocks.push({ kind: "p", lines: [raw] });
  }
  return blocks.filter((b) => b.kind !== "p" || b.lines.length > 0);
}

/** Antwort der Assistentin: Absätze, Listen untereinander, **fett**; kein HTML, keine Links als Markup. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {toBlocks(text).map((b, i) => {
        const k = String(i);
        if (b.kind === "h")
          return (
            <p key={k} className="rt-h">
              {bold(b.text, k)}
            </p>
          );
        if (b.kind === "p")
          return (
            <p key={k} className="rt-p">
              {b.lines.flatMap((l, j) =>
                j === 0
                  ? bold(l, `${k}-${j}`)
                  : // biome-ignore lint/suspicious/noArrayIndexKey: statische Zerlegung eines Textes
                    [<br key={`${k}-br${j}`} />, ...bold(l, `${k}-${j}`)],
              )}
            </p>
          );
        const List = b.kind;
        return (
          <List key={k} className="rt-list">
            {b.items.map((it, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: statische Zerlegung eines Textes
              <li key={j}>{bold(it, `${k}-${j}`)}</li>
            ))}
          </List>
        );
      })}
    </>
  );
}
