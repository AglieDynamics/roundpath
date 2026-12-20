"use client";

import { useState, useTransition } from "react";
import { shareReportAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import s from "./evaluate.module.css";

export type ShareCandidateView = { id: string; name: string; hasLink: boolean };

/** Lists longer than this get a filter box. */
const FILTER_FROM = 8;

/**
 * Chooses who receives the released report: investors from the raise board (each gets their
 * own tracked link) or one named recipient. RoundPath never sends the report itself; the
 * founder sends each link.
 */
export function ShareReport({
  slug,
  orderId,
  candidates,
  canPickInvestors,
}: {
  slug: string;
  orderId: string;
  candidates: ShareCandidateView[];
  canPickInvestors: boolean;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [label, setLabel] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | undefined>();
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const query = filter.trim().toLowerCase();
  const shown = query ? candidates.filter((c) => c.name.toLowerCase().includes(query)) : candidates;
  const count = picked.size + (label.trim() ? 1 : 0);

  const toggle = (id: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = () => {
    setError(null);
    setLabelError(undefined);
    setDone(null);
    if (count === 0) {
      setLabelError(canPickInvestors ? "Choose an investor or name who gets the link" : "Name who gets the link");
      return;
    }
    start(async () => {
      const result = await shareReportAction(slug, orderId, { investorIds: [...picked], label });
      if (!result.ok) {
        setError(result.error);
        setLabelError(result.fieldErrors?.label);
        return;
      }
      const { created, alreadyShared } = result.data;
      setPicked(new Set());
      setLabel("");
      setDone(
        `${created === 1 ? "1 link is" : `${created} links are`} ready below: copy each one and send it yourself.${
          alreadyShared > 0 ? ` ${alreadyShared === 1 ? "One investor already had" : `${alreadyShared} investors already had`} a live link and kept it.` : ""
        }`,
      );
    });
  };

  return (
    <form
      className={s.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="ok">{done}</Alert> : null}
      {canPickInvestors ? (
        candidates.length > 0 ? (
          <fieldset className={s.fieldset}>
            <legend>Investors on your raise board</legend>
            {candidates.length > FILTER_FROM ? (
              <TextField
                label="Find an investor"
                name="share-filter"
                type="search"
                autoComplete="off"
                value={filter}
                onChange={(e) => setFilter(e.currentTarget.value)}
              />
            ) : null}
            <div className={s.pickList} role="group" aria-label="Investors">
              {shown.length === 0 ? <p className={s.small}>No investor matches “{filter.trim()}”.</p> : null}
              {shown.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.hasLink ? `${c.name} (has a live link)` : c.name}
                  checked={picked.has(c.id)}
                  disabled={pending || c.hasLink}
                  onChange={(e) => toggle(c.id, e.currentTarget.checked)}
                />
              ))}
            </div>
          </fieldset>
        ) : (
          <p className={s.muted}>Your raise board has no investors yet. Name who gets the link instead.</p>
        )
      ) : null}
      <TextField
        label={canPickInvestors ? "Or someone not on your board" : "Who gets the link"}
        name="recipient"
        value={label}
        maxLength={120}
        autoComplete="off"
        hint="A name you’ll recognise in the view log, like Ana Ruiz, Northzone."
        error={labelError}
        disabled={pending}
        onChange={(e) => setLabel(e.currentTarget.value)}
      />
      <div className={s.submitRow}>
        <p className={s.small}>Each recipient gets their own link, so you see who opened it and when. You can turn a link off at any time.</p>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : count > 1 ? `Create ${count} links` : "Create link"}
        </Button>
      </div>
    </form>
  );
}
