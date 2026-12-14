import type { ThreadMessage } from "@/lib/evaluate/premium-orders";
import { dateTime } from "@/lib/format";
import { AnswerForm, type AnswerTarget } from "./AnswerForm";
import s from "./evaluate.module.css";

/**
 * The order thread: reviewer questions (with the gate and role asking), the customer's answers
 * with their evidence files, and review notes such as a gate sent back. The answer form shows
 * while a question waits on them; it answers the founder's order, or through the bound
 * actions given (e.g. on the application page of a review an investor requested).
 */
export function OrderThread({
  messages,
  openQuestions,
  canAnswer,
  ...target
}: {
  messages: ThreadMessage[];
  openQuestions: number;
  canAnswer: boolean;
} & AnswerTarget) {
  return (
    <section className={s.section} aria-labelledby="thread-title">
      <div className={s.sectionHead}>
        <h2 id="thread-title">Questions and answers</h2>
        {openQuestions > 0 ? (
          <span className={`${s.tag} ${s.tagWarn}`}>
            {openQuestions} waiting for you
          </span>
        ) : null}
      </div>
      {messages.length === 0 ? (
        <p className={s.muted}>
          No questions so far. If a reviewer needs evidence, their question shows here and we email you. The delivery clock pauses
          until you answer.
        </p>
      ) : (
        <ol className={s.thread}>
          {messages.map((m) => (
            <li key={m.id} className={s.message} data-author={m.author}>
              <div className={s.messageHead}>
                <b>{m.authorLabel}</b>
                <span className={`${s.small} num`}>{dateTime(m.createdAt)}</span>
                {m.isQuestion ? (
                  <span className={m.answeredAt ? `${s.tag} ${s.tagOk}` : `${s.tag} ${s.tagWarn}`}>
                    {m.answeredAt ? "Question, answered" : "Question, waiting for you"}
                  </span>
                ) : m.author === "system" ? (
                  <span className={s.tag}>Review note</span>
                ) : null}
              </div>
              {m.body ? <p className={s.messageBody}>{m.body}</p> : null}
              {m.files.length > 0 ? (
                <ul className={s.messageFiles} aria-label="Attached files">
                  {m.files.map((f) => (
                    <li key={f.id}>
                      <a href={`/api/files/${f.id}`} target="_blank" rel="noopener">
                        {f.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {canAnswer && openQuestions > 0 ? <AnswerForm {...target} /> : null}
    </section>
  );
}
