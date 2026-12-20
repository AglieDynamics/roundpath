import type { CSSProperties, ReactNode } from "react";
import s from "./ui.module.css";

export function EmptyState({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={s.empty}>
      <b>{title}</b>
      {children ? <p>{children}</p> : null}
      {actions ? <div className={s.actions}>{actions}</div> : null}
    </div>
  );
}

type AlertTone = "info" | "error" | "warn" | "ok";
const ALERT: Record<AlertTone, string> = { info: "", error: s.alertError!, warn: s.alertWarn!, ok: s.alertOk! };

export function Alert({ tone = "info", title, children }: { tone?: AlertTone; title?: string; children?: ReactNode }) {
  return (
    <div className={[s.alert, ALERT[tone]].filter(Boolean).join(" ")} role={tone === "error" ? "alert" : "status"}>
      {title ? <b>{title}</b> : null}
      {children ? <div>{children}</div> : null}
    </div>
  );
}

/** Placeholder block shaped like the content it stands in for. */
export function Skeleton({ height = 16, width = "100%", style }: { height?: number; width?: number | string; style?: CSSProperties }) {
  return <div className={s.skeleton} style={{ height, width, ...style }} aria-hidden="true" />;
}

/** Loading placeholder for a page: a header line and a few content blocks. */
export function PageSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton height={32} width={280} />
      <Skeleton height={16} width={420} style={{ marginTop: 10 }} />
      <div style={{ display: "grid", gap: 12, marginTop: 24 }}>
        {Array.from({ length: blocks }, (_, i) => (
          <Skeleton key={i} height={96} />
        ))}
      </div>
    </div>
  );
}
