import type { ReactNode } from "react";
import s from "./ui.module.css";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={s.pageHeader}>
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className={s.actions}>{actions}</div> : null}
    </div>
  );
}

export function Card({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={[s.card, className].filter(Boolean).join(" ")}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}

export function Kpis({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div className={s.kpis}>
      {items.map((k) => (
        <div key={k.label} className={s.kpi}>
          <b>{k.value}</b>
          <span>{k.label}</span>
        </div>
      ))}
    </div>
  );
}

export type Tone = "neutral" | "ok" | "warn" | "danger" | "accent";

const TONE: Record<Tone, string> = {
  neutral: "",
  ok: s.toneOk!,
  warn: s.toneWarn!,
  danger: s.toneDanger!,
  accent: s.toneAccent!,
};

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={[s.pill, TONE[tone]].filter(Boolean).join(" ")}>{children}</span>;
}

/** Vertical rhythm for page sections (16px), or tight (8px) for related items. */
export function Stack({ children, tight = false, as: Tag = "div" }: { children: ReactNode; tight?: boolean; as?: "div" | "section" }) {
  return <Tag className={tight ? s.stackTight : s.stack}>{children}</Tag>;
}
