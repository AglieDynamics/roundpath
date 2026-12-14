import { Pill } from "@/components/ui/Layout";
import { dateTime, fileSize } from "@/lib/format";
import type { ThreadMessage } from "@/lib/review/orders";
import r from "./review.module.css";

const ROLE: Record<ThreadMessage["author"], string> = { founder: "Founder", investor: "Investor", reviewer: "Reviewer", system: "RoundPath" };

/**
 * The order thread as the customer also sees it: questions, answers and send-back notes.
 * Answers are the founder's on their own order, the investor's on a review they requested.
 */
export function OrderThread({ messages, customer }: { messages: readonly ThreadMessage[]; customer: "founder" | "investor" }) {
  if (messages.length === 0) return <p className={r.muted}>{`No messages yet. Questions to the ${customer} and send-back notes show here.`}</p>;
  return (
    <ol className={r.thread}>
      {messages.map((m) => (
        <li key={m.id} className={r.message} data-author={m.author}>
          <div className={r.messageMeta}>
            <b>{m.author === "system" ? ROLE.system : (m.authorName ?? ROLE[m.author])}</b>
            {m.author !== "system" ? <span>{ROLE[m.author]}</span> : null}
            {m.gate ? <Pill>{m.gate}</Pill> : null}
            <span className="num">{dateTime(m.createdAt)}</span>
            {m.isQuestion ? (
              m.answeredAt ? (
                <Pill tone="ok">Answered {dateTime(m.answeredAt)}</Pill>
              ) : (
                <Pill tone="warn">Waiting for an answer</Pill>
              )
            ) : null}
          </div>
          <p>{m.body}</p>
          {m.files.length > 0 ? (
            <ul className={r.fileList}>
              {m.files.map((f) => (
                <li key={f.id}>
                  <a href={`/review/files/${f.id}`} target="_blank" rel="noopener">
                    {f.filename}
                  </a>
                  <span className={`${r.sub} num`}>{fileSize(f.sizeBytes)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
