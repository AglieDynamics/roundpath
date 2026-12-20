import type { Block } from "@/lib/lp/template";
import s from "./lp.module.css";

/** A rendered letter or statement: the same headings, paragraphs and bullets the PDF prints. */
export function ReportBlocks({ blocks, label }: { blocks: Block[]; label: string }) {
  return (
    <article className={s.letter} aria-label={label}>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case "heading":
            return <h3 key={i}>{block.text}</h3>;
          case "paragraph":
            return <p key={i}>{block.text}</p>;
          case "bullets":
            return (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            );
        }
      })}
    </article>
  );
}
