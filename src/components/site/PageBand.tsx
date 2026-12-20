import type { ReactNode } from "react";
import s from "./site.module.css";

/** The navy title band at the top of each public tool, ending in the brand gradient rule. */
export function PageBand({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <section className={s.band} aria-labelledby="page-title">
      <div className={`wrap ${s.bandInner}`}>
        <p className={s.bandKicker}>{kicker}</p>
        <h1 id="page-title">{title}</h1>
        {children ? <p className={s.bandLead}>{children}</p> : null}
      </div>
    </section>
  );
}
