"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  addDirectoryInvestorsAction,
  addManualInvestorAction,
  searchDirectoryAction,
  type DirectoryResult,
} from "@/app/(app)/w/[slug]/raise/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Layout";
import { Alert, EmptyState } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import type { ShortlistCandidate } from "@/lib/raise/pipeline";
import s from "./pipeline.module.css";

type Pane = "shortlist" | "directory" | "manual";
const PANES: { id: Pane; label: string }[] = [
  { id: "shortlist", label: "Shortlist" },
  { id: "directory", label: "Directory" },
  { id: "manual", label: "By name" },
];

const describe = (type: string | null, location: string | null) => [type, location].filter(Boolean).join(" · ");
const plural = (n: number) => `${n} investor${n === 1 ? "" : "s"}`;

function ShortlistPane({ slug, shortlist, onDone }: { slug: string; shortlist: ShortlistCandidate[]; onDone: (message: string) => void }) {
  const [selected, setSelected] = useState(() => new Set(shortlist.filter((c) => !c.onBoard).map((c) => c.investorId)));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (shortlist.length === 0) {
    return (
      <EmptyState
        title="Your shortlist is empty"
        actions={
          <ButtonLink href="/match" variant="secondary">
            Find investors in Match
          </ButtonLink>
        }
      >
        Save investors in Match to add them here in one click, or search the directory.
      </EmptyState>
    );
  }

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addDirectoryInvestorsAction(slug, [...selected]);
          if (r.ok) onDone(`Added ${plural(r.data.added)} to Target.`);
          else setError(r.error);
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <fieldset className={s.formStack}>
        <legend className="visually-hidden">Investors on your shortlist</legend>
        <ul className={s.pickList}>
          {shortlist.map((c) => (
            <li key={c.investorId}>
              <label className={s.pick}>
                <input
                  type="checkbox"
                  checked={c.onBoard || selected.has(c.investorId)}
                  disabled={c.onBoard}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(c.investorId);
                    else next.delete(c.investorId);
                    setSelected(next);
                  }}
                />
                <span className={s.pickText}>
                  <b>{c.name}</b>
                  <span>{describe(c.type, c.location)}</span>
                </span>
                {c.onBoard ? <Pill>On your board</Pill> : null}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className={s.formActions}>
        <Button type="submit" disabled={pending || selected.size === 0}>
          {pending ? "Adding…" : selected.size === 0 ? "Pick investors to add" : `Add ${plural(selected.size)}`}
        </Button>
      </div>
    </form>
  );
}

const SEARCH_DELAY_MS = 250;

function DirectoryPane({ slug, onAdded }: { slug: string; onAdded: (message: string) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DirectoryResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [addingId, setAddingId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const pending = timer;
    return () => {
      if (pending.current) clearTimeout(pending.current);
    };
  }, []);

  function runSearch(term: string) {
    const request = ++latest.current;
    startSearch(async () => {
      const r = await searchDirectoryAction(slug, term);
      if (request !== latest.current) return;
      if (r.ok) {
        setResults(r.data);
        setError(null);
      } else {
        setError(r.error);
      }
    });
  }

  function onQueryChange(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    if (value.trim().length < 2) {
      latest.current++;
      setResults(null);
      setError(null);
      return;
    }
    timer.current = setTimeout(() => runSearch(value), SEARCH_DELAY_MS);
  }

  async function add(result: DirectoryResult) {
    setAddingId(result.id);
    const r = await addDirectoryInvestorsAction(slug, [result.id]);
    setAddingId(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setResults((current) => current?.map((x) => (x.id === result.id ? { ...x, onBoard: true } : x)) ?? null);
    onAdded(`Added ${result.name} to Target.`);
  }

  return (
    <div className={s.formStack}>
      <TextField
        label="Search the directory"
        name="directoryQuery"
        type="search"
        autoComplete="off"
        placeholder="Fund or firm name"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        hint="18,000+ funds, accelerators and angel networks."
      />
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="visually-hidden" aria-live="polite">
        {results === null ? "" : `${results.length} result${results.length === 1 ? "" : "s"}`}
      </p>
      <div aria-busy={searching}>
        {results === null ? null : results.length === 0 ? (
          <p className={s.muted}>No investors match “{query.trim()}”. Check the spelling, or add them by name.</p>
        ) : (
          <ul className={s.pickList} aria-label="Search results">
            {results.map((r) => (
              <li key={r.id} className={s.pickRow}>
                <span className={s.pickText}>
                  <b>{r.name}</b>
                  <span>{describe(r.type, r.location)}</span>
                </span>
                {r.onBoard ? (
                  <Pill tone="ok">On your board</Pill>
                ) : (
                  <Button variant="secondary" disabled={addingId !== null} onClick={() => add(r)} aria-label={`Add ${r.name}`}>
                    {addingId === r.id ? "Adding…" : "Add"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ManualPane({ slug, onDone }: { slug: string; onDone: (message: string) => void }) {
  const [result, setResult] = useState<ActionResult<{ id: string }> | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const name = String(data.get("name") ?? "").trim();
        start(async () => {
          const r = await addManualInvestorAction(slug, data);
          setResult(r);
          if (r.ok) onDone(`Added ${name} to Target.`);
        });
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <div className={s.formGrid}>
        <TextField className={s.wide} label="Investor name" name="name" required maxLength={120} autoComplete="organization" error={errors.name} />
        <TextField label="Type" name="investorType" maxLength={60} placeholder="Angel, VC fund…" error={errors.investorType} />
        <TextField label="Website" name="website" inputMode="url" autoComplete="url" placeholder="fund.com" error={errors.website} />
        <TextField label="Contact name" name="contactName" autoComplete="off" maxLength={120} error={errors.contactName} />
        <TextField label="Contact email" name="contactEmail" type="email" autoComplete="off" error={errors.contactEmail} />
        <TextField
          className={s.wide}
          label="Warm intro path"
          name="warmIntroPath"
          maxLength={300}
          placeholder="Who can introduce you"
          error={errors.warmIntroPath}
        />
        <TextField label="Amount targeted" name="amountTargeted" inputMode="decimal" autoComplete="off" placeholder="250k" error={errors.amountTargeted} />
      </div>
      <div className={s.formActions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add investor"}
        </Button>
      </div>
    </form>
  );
}

/** "Add investors": from the shortlist in one click, from a directory search, or by name. */
export function AddInvestors({
  slug,
  shortlist,
  disabled = false,
}: {
  slug: string;
  shortlist: ShortlistCandidate[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<Pane>(shortlist.some((c) => !c.onBoard) ? "shortlist" : "directory");
  const [status, setStatus] = useState("");

  function done(message: string) {
    setStatus(message);
    setOpen(false);
  }

  return (
    <>
      <Button disabled={disabled} onClick={() => setOpen(true)}>
        Add investors
      </Button>
      <p className="visually-hidden" aria-live="polite">
        {status}
      </p>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add investors">
        <div className={s.tabs}>
          <div className={s.segmented} role="group" aria-label="Add from">
            {PANES.map((p) => (
              <button key={p.id} type="button" aria-pressed={pane === p.id} onClick={() => setPane(p.id)}>
                {p.label}
                {p.id === "shortlist" && shortlist.length > 0 ? <span className="num">&nbsp;({shortlist.length})</span> : null}
              </button>
            ))}
          </div>
        </div>
        {pane === "shortlist" ? <ShortlistPane slug={slug} shortlist={shortlist} onDone={done} /> : null}
        {pane === "directory" ? <DirectoryPane slug={slug} onAdded={setStatus} /> : null}
        {pane === "manual" ? <ManualPane slug={slug} onDone={done} /> : null}
      </Dialog>
    </>
  );
}
