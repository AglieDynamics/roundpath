import type { ValidationCheck } from "@/db/schema";
import s from "./triage.module.css";

const CHECK_LABEL: Record<ValidationCheck["check"], string> = {
  required_fields: "Required fields",
  file_type: "Deck",
  domain_resolves: "Company domain",
  email_domain: "Founder email",
  duplicate: "Earlier applications",
  thesis: "Thesis",
};

function Mark({ ok }: { ok: boolean }) {
  return ok ? (
    <svg className={s.checkOk} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  ) : (
    <svg className={s.checkWarn} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M12 8v5M12 16.5v.5" />
      <circle cx="12" cy="12" r="9.5" />
    </svg>
  );
}

/** The submission checks in plain words, passed or flagged. */
export function ValidationList({ checks }: { checks: readonly ValidationCheck[] }) {
  if (checks.length === 0) return <p className={s.muted}>No checks were recorded for this application.</p>;
  return (
    <ul className={s.checks}>
      {checks.map((check) => (
        <li key={check.check} className={s.check}>
          <Mark ok={check.ok} />
          <span>
            <b>{CHECK_LABEL[check.check]}:</b> {check.message}
            <span className="visually-hidden">{check.ok ? " (passed)" : " (flagged)"}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
