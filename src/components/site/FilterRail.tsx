"use client";

import { useId, useState, type ReactNode } from "react";
import f from "./filters.module.css";

/**
 * Side panel for a form that drives a list. On narrow screens it folds to a one-line
 * summary so the results stay in reach; on wide screens it is always open and sticky.
 */
export function FilterRail({
  title,
  summary,
  defaultCollapsed = false,
  actions,
  children,
}: {
  title: string;
  /** One line describing the current choices, shown while folded. */
  summary: string;
  defaultCollapsed?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  return (
    <aside className={f.rail} aria-labelledby={`${id}-title`}>
      <div className={f.railHead}>
        <h2 id={`${id}-title`}>{title}</h2>
        <div className={f.railHeadActions}>
          {actions}
          <button
            type="button"
            className={f.railToggle}
            aria-expanded={!collapsed}
            aria-controls={`${id}-body`}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? "Show" : "Hide"}
          </button>
        </div>
      </div>
      {collapsed ? <p className={f.railSummary}>{summary}</p> : null}
      <div id={`${id}-body`} className={collapsed ? f.bodyCollapsed : f.body}>
        {children}
      </div>
    </aside>
  );
}
