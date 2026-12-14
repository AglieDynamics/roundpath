"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { saveMatchAddressesAction } from "@/app/(app)/w/[slug]/settings/connections/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Layout";
import { Alert, EmptyState } from "@/components/ui/States";
import { integer } from "@/lib/format";
import type { BoardAddress } from "@/lib/integrations/mail/match-addresses";
import s from "./mail.module.css";

const NAMES_SHOWN = 3;

function investorNames(names: readonly string[]): string {
  const shown = names.slice(0, NAMES_SHOWN).join(", ");
  return names.length > NAMES_SHOWN ? `${shown} and ${integer(names.length - NAMES_SHOWN)} more` : shown;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((value) => b.has(value));
}

function AddressList({
  addresses,
  chosen,
  onToggle,
  locked,
}: {
  addresses: readonly BoardAddress[];
  chosen: ReadonlySet<string>;
  onToggle: (address: string) => void;
  /** Addresses that can't be ticked now (no access to add). */
  locked: (address: BoardAddress) => boolean;
}) {
  return (
    <ul className={s.addresses}>
      {addresses.map((item) => (
        <li key={item.address}>
          <label className={s.addressRow}>
            <input
              type="checkbox"
              checked={chosen.has(item.address)}
              disabled={locked(item)}
              onChange={() => onToggle(item.address)}
            />
            <span className={s.addressText}>
              <b>{item.address}</b>
              <span>{investorNames(item.investors)}</span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/**
 * The board's investor addresses with a tick for each one the person's mailbox logs. Anyone
 * on the team can type a contact email, so a new or changed one waits here for the mailbox's
 * owner. Saving newly ticked addresses reads the last 90 days again for them.
 */
export function MatchAddresses({
  slug,
  addresses,
  canAdd,
}: {
  slug: string;
  /** Waiting addresses first, then confirmed ones. */
  addresses: readonly BoardAddress[];
  /** Member access on a plan with Raise: may tick waiting addresses. Unticking is always allowed. */
  canAdd: boolean;
}) {
  const savedKey = addresses
    .filter((a) => a.confirmed)
    .map((a) => a.address)
    .join("\n");
  const saved = useMemo<ReadonlySet<string>>(() => new Set(savedKey === "" ? [] : savedKey.split("\n")), [savedKey]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(saved);
  // After a save the page sends the stored choice back; start from it again.
  const [chosenFrom, setChosenFrom] = useState(savedKey);
  if (chosenFrom !== savedKey) {
    setChosenFrom(savedKey);
    setChosen(saved);
  }
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const waiting = addresses.filter((a) => !a.confirmed);
  const logged = addresses.filter((a) => a.confirmed);
  const changed = !sameSet(chosen, saved);

  const toggle = (address: string) => {
    setNote(null);
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(address)) next.delete(address);
      else next.add(address);
      return next;
    });
  };
  const tickAllWaiting = () => {
    setNote(null);
    setChosen((current) => new Set([...current, ...waiting.map((a) => a.address)]));
  };
  const locked = (item: BoardAddress) => !canAdd && !item.confirmed;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!changed) return;
    start(async () => {
      const result = await saveMatchAddressesAction(slug, { addresses: [...chosen] });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      const { added, rescan } = result.data;
      setNote(
        rescan
          ? "Saved. Reading the last 90 days again for the addresses you added; entries show on investor cards as they’re found."
          : added > 0
            ? "Saved. Earlier mail with the addresses you added is read once you reconnect."
            : "Saved.",
      );
    });
  };

  return (
    <section className={s.section} aria-labelledby="match-title">
      <div className={s.sectionHead}>
        <h2 id="match-title">Investors your mailbox logs</h2>
        <p>
          Only emails with the addresses ticked here are logged. When someone on your team adds or changes an investor’s
          email, it waits here until you confirm it.
        </p>
      </div>
      {addresses.length === 0 ? (
        <EmptyState
          title="No investor emails yet"
          actions={
            <ButtonLink href={`/w/${slug}/raise`} variant="secondary">
              Open your raise board
            </ButtonLink>
          }
        >
          Add an investor’s email on their page. It shows up here for you to confirm.
        </EmptyState>
      ) : (
        <form className={s.matchForm} onSubmit={submit}>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {waiting.length > 0 ? (
            <fieldset className={s.group}>
              <legend>
                Waiting for you <Pill tone="warn">{integer(waiting.length)}</Pill>
              </legend>
              <p className={s.groupHint}>
                {canAdd
                  ? "Nothing is logged with these until you tick them."
                  : "Nothing is logged with these. Ticking them needs member access and a plan with Raise."}
              </p>
              <AddressList addresses={waiting} chosen={chosen} onToggle={toggle} locked={locked} />
              {canAdd && waiting.length > 1 ? (
                <div>
                  <Button variant="ghost" size="small" onClick={tickAllWaiting}>
                    Tick all waiting
                  </Button>
                </div>
              ) : null}
            </fieldset>
          ) : null}
          {logged.length > 0 ? (
            <fieldset className={s.group}>
              <legend>
                Logged from your mailbox <Pill tone="ok">{integer(logged.length)}</Pill>
              </legend>
              <AddressList addresses={logged} chosen={chosen} onToggle={toggle} locked={locked} />
            </fieldset>
          ) : null}
          <div className={s.actions}>
            <Button type="submit" disabled={!changed || pending} aria-busy={pending}>
              {pending ? "Saving…" : "Save choices"}
            </Button>
            {note ? (
              <p className={s.actionNote} role="status">
                {note}
              </p>
            ) : null}
          </div>
        </form>
      )}
    </section>
  );
}
