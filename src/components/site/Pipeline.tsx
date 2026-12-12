"use client";

import Link from "next/link";
import { createContext, use, useState, useTransition, type ReactNode } from "react";
import { addToPipelineAction } from "@/app/(site)/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import type { PipelineWorkspace } from "@/lib/directory/types";
import { integer } from "@/lib/format";
import type { MatchInput } from "@/lib/match/score";
import s from "./site.module.css";

type Outcome =
  | { tone: "ok"; text: string; slug: string }
  | { tone: "error"; text: string; billingSlug: string | null };

type Pipeline = {
  workspaces: PipelineWorkspace[];
  workspace: PipelineWorkspace;
  chooseWorkspace: (slug: string) => void;
  investorIds: string[];
  selected: ReadonlySet<string>;
  toggle: (id: string, on: boolean) => void;
  selectAll: (on: boolean) => void;
  add: (ids: string[]) => void;
  pending: boolean;
  pendingIds: ReadonlySet<string>;
  addedIds: ReadonlySet<string>;
  outcome: Outcome | null;
  dismiss: () => void;
};

const PipelineContext = createContext<Pipeline | null>(null);

function usePipeline(): Pipeline {
  const value = use(PipelineContext);
  if (!value) throw new Error("Pipeline controls must be used inside PipelineProvider");
  return value;
}

function plural(n: number, one: string, many: string): string {
  return `${integer(n)} ${n === 1 ? one : many}`;
}

/**
 * Selection and "Add to pipeline" for a list of directory investors. `match` is the input
 * the list was ranked with; without it the server scores against the saved Match profile.
 */
export function PipelineProvider({
  workspaces,
  investorIds,
  match,
  children,
}: {
  /** At least one founder workspace. */
  workspaces: [PipelineWorkspace, ...PipelineWorkspace[]];
  investorIds: string[];
  match: MatchInput | null;
  children: ReactNode;
}) {
  const [slug, setSlug] = useState(workspaces[0].slug);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [addedIds, setAddedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pending, startTransition] = useTransition();

  const workspace = workspaces.find((w) => w.slug === slug) ?? workspaces[0];
  // Selections only count for investors still in the list.
  const selected = new Set(investorIds.filter((id) => selectedIds.has(id)));

  const add = (ids: string[]) => {
    setPendingIds(new Set(ids));
    setOutcome(null);
    startTransition(async () => {
      const result = await addToPipelineAction({ slug: workspace.slug, investorIds: ids, match });
      setPendingIds(new Set());
      if (!result.ok) {
        setOutcome({ tone: "error", text: result.error, billingSlug: workspace.hasRaiseCrm ? null : workspace.slug });
        return;
      }
      const { added, skipped, workspaceName } = result.data;
      setAddedIds((prev) => new Set([...prev, ...ids]));
      setSelectedIds((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
      const parts = [
        added > 0 ? `Added ${plural(added, "investor", "investors")} to ${workspaceName}’s pipeline.` : `Nothing new to add to ${workspaceName}’s pipeline.`,
        skipped > 0 ? `${plural(skipped, "was", "were")} already there.` : "",
      ];
      setOutcome({ tone: "ok", text: parts.filter(Boolean).join(" "), slug: workspace.slug });
    });
  };

  const value: Pipeline = {
    workspaces,
    workspace,
    chooseWorkspace: (next) => {
      setSlug(next);
      setAddedIds(new Set());
      setOutcome(null);
    },
    investorIds,
    selected,
    toggle: (id, on) =>
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    selectAll: (on) => setSelectedIds(on ? new Set(investorIds) : new Set()),
    add,
    pending,
    pendingIds,
    addedIds,
    outcome,
    dismiss: () => setOutcome(null),
  };

  return (
    <PipelineContext value={value}>
      {children}
      <PipelineDock />
    </PipelineContext>
  );
}

/** Workspace picker, select-all and add-all, above the list. */
export function PipelineToolbar() {
  const { workspaces, workspace, chooseWorkspace, investorIds, selected, selectAll, add, pending } = usePipeline();
  const allSelected = investorIds.length > 0 && selected.size === investorIds.length;
  return (
    <div className={s.pipelineTools}>
      {workspaces.length > 1 ? (
        <label>
          Add to
          <select value={workspace.slug} onChange={(e) => chooseWorkspace(e.target.value)}>
            {workspaces.map((w) => (
              <option key={w.slug} value={w.slug}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span className={s.pipelineHint}>
          Adding to <b>{workspace.name}</b>’s pipeline
        </span>
      )}
      <div className={s.toolsEnd}>
        <label className={s.selectBox}>
          <input type="checkbox" checked={allSelected} onChange={(e) => selectAll(e.target.checked)} />
          Select all
        </label>
        <Button variant="secondary" size="small" disabled={pending} onClick={() => add(investorIds)}>
          Add all {integer(investorIds.length)} to pipeline
        </Button>
      </div>
    </div>
  );
}

export function SelectInvestor({ investorId, investorName }: { investorId: string; investorName: string }) {
  const { selected, toggle } = usePipeline();
  return (
    <label className={s.selectBox}>
      <input type="checkbox" checked={selected.has(investorId)} onChange={(e) => toggle(investorId, e.target.checked)} />
      <span className="visually-hidden">Select {investorName}</span>
    </label>
  );
}

export function AddToPipelineButton({ investorId, investorName }: { investorId: string; investorName: string }) {
  const { add, pending, pendingIds, addedIds } = usePipeline();
  if (addedIds.has(investorId)) {
    return (
      <Button variant="ghost" size="small" disabled className={s.added}>
        In pipeline<span className="visually-hidden">: {investorName}</span>
      </Button>
    );
  }
  const adding = pendingIds.has(investorId);
  return (
    <Button variant="secondary" size="small" disabled={pending} aria-busy={adding} onClick={() => add([investorId])}>
      {adding ? "Adding…" : "Add to pipeline"}
      <span className="visually-hidden">: {investorName}</span>
    </Button>
  );
}

/** Sticky bar for the selection and the result of the last add. Its status region stays mounted so results are announced. */
function PipelineDock() {
  const { selected, add, selectAll, pending, outcome, dismiss } = usePipeline();
  return (
    <div className={selected.size > 0 || outcome ? s.pipelineDock : undefined}>
      {selected.size > 0 ? (
        <div className={s.dockRow}>
          <b>{plural(selected.size, "investor", "investors")} selected</b>
          <Button variant="ghost" size="small" onClick={() => selectAll(false)}>
            Clear
          </Button>
          <Button size="small" disabled={pending} aria-busy={pending} onClick={() => add([...selected])}>
            {pending ? "Adding…" : "Add selected to pipeline"}
          </Button>
        </div>
      ) : null}
      <div role="status">
        {outcome ? (
          <div className={`${s.dockMessage} ${outcome.tone === "ok" ? s.dockOk : s.dockError}`}>
            <p>
              {outcome.text}{" "}
              {outcome.tone === "ok" ? (
                <Link href={`/w/${outcome.slug}/raise`}>Open pipeline</Link>
              ) : outcome.billingSlug ? (
                <Link href={`/w/${outcome.billingSlug}/settings/billing`}>See plans</Link>
              ) : null}
            </p>
            <Button variant="ghost" size="small" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** For signed-in people without a founder workspace: where pipelines come from. */
export function PipelineSetupNote() {
  return (
    <p className={s.pipelineHint}>
      Create a founder workspace to add these investors to a round pipeline.{" "}
      <ButtonLink href="/onboarding" variant="ghost" size="small">
        Create workspace
      </ButtonLink>
    </p>
  );
}
