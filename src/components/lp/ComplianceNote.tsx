import type { ReactNode } from "react";
import s from "./lp.module.css";

/** The plain statement of what RoundPath does and doesn't do, beside calls, distributions and co-invest. */
export function ComplianceNote({ children }: { children: ReactNode }) {
  return (
    <p className={s.note}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <span>{children}</span>
    </p>
  );
}
