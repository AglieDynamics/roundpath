"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { saveListingAction, takeDownListingAction } from "@/app/(app)/w/[slug]/raise/listing/actions";
import { ListingCard } from "@/components/portfolio/sourcing/ListingCard";
import { SectorPicker } from "@/components/portfolio/sourcing/SectorPicker";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { date } from "@/lib/format";
import { isCurrency, isSector } from "@/lib/portfolio/deals-rules";
import type { DeckOption, ListingState } from "@/lib/portfolio/listing";
import {
  LISTING_NAME_MAX,
  listingPreview,
  MAX_LISTING_SECTORS,
  ONE_LINER_MAX,
  TRACTION_MAX,
  type ListingInput,
} from "@/lib/portfolio/listing-rules";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES } from "@/lib/taxonomy";
import s from "./listing.module.css";

const STAGE_OPTIONS = COMPANY_STAGES.map((st) => ({ value: st, label: COMPANY_STAGE_LABEL[st] }));
const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

/**
 * The founder's Sourcing listing: the form, a live preview of what signed-in investors see,
 * and publish, save or take down.
 */
export function ListingEditor({
  slug,
  workspaceId,
  initial,
  state,
  decks,
  countries,
  canEdit,
}: {
  slug: string;
  workspaceId: string;
  initial: ListingInput;
  state: ListingState | null;
  decks: DeckOption[];
  countries: readonly string[];
  canEdit: boolean;
}) {
  const [draft, setDraft] = useState<ListingInput>(initial);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [confirmTakeDown, setConfirmTakeDown] = useState(false);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const published = state?.published ?? false;
  const set = (patch: Partial<ListingInput>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setResult(null);
  };

  const save = (publish: boolean) =>
    start(async () => {
      setResult(await saveListingAction(slug, draft, publish));
    });

  const countryOptions = [
    { value: "", label: "Not set" },
    ...(draft.country && !countries.includes(draft.country) ? [{ value: draft.country, label: draft.country }] : []),
    ...countries.map((c) => ({ value: c, label: c })),
  ];
  const deckOptions = [{ value: "", label: "Don’t share a deck" }, ...decks.map((d) => ({ value: d.id, label: d.label }))];

  return (
    <div className={s.stack}>
      <div className={s.status} role="status">
        <div className={s.statusLine}>
          {published ? <Pill tone="ok">Published</Pill> : <Pill>{state ? "Draft" : "Not listed"}</Pill>}
          <p>
            {published
              ? `Signed-in investors on RoundPath can see this listing${state?.publishedAt ? ` since ${date(state.publishedAt)}` : ""}.`
              : "Only your team sees this until you publish it."}
          </p>
        </div>
        {canEdit && published ? (
          <Button variant="danger" disabled={pending} onClick={() => setConfirmTakeDown(true)}>
            Take down
          </Button>
        ) : null}
      </div>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}

      <div className={s.layout}>
        <form
          className={s.form}
          aria-label="Your listing"
          onSubmit={(e) => {
            e.preventDefault();
            save(!published);
          }}
        >
          <fieldset className={s.grid} disabled={!canEdit || pending}>
            <legend className="visually-hidden">Company, round and contact</legend>
            <TextField
              label="Company"
              name="name"
              required
              maxLength={LISTING_NAME_MAX}
              autoComplete="organization"
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              error={errors.name}
            />
            <TextField
              label="Website"
              name="website"
              inputMode="url"
              autoComplete="url"
              placeholder="acme.com"
              value={draft.website}
              onChange={(e) => set({ website: e.target.value })}
              error={errors.website}
            />
            <TextField
              className={s.wide}
              label="One-line pitch"
              name="oneLiner"
              required
              maxLength={ONE_LINER_MAX}
              placeholder="Payroll for remote teams in Europe"
              value={draft.oneLiner}
              onChange={(e) => set({ oneLiner: e.target.value })}
              hint={`${draft.oneLiner.length} of ${ONE_LINER_MAX} characters`}
              error={errors.oneLiner}
            />
            <SelectField
              label="Stage"
              name="stage"
              options={STAGE_OPTIONS}
              value={draft.stage}
              onChange={(e) => {
                const stage = COMPANY_STAGES.find((st) => st === e.target.value);
                if (stage) set({ stage });
              }}
              error={errors.stage}
            />
            <SelectField
              label="Country"
              name="country"
              options={countryOptions}
              value={draft.country}
              onChange={(e) => set({ country: e.target.value })}
              error={errors.country}
            />
            <div className={s.amount}>
              <TextField
                label="Round size"
                name="roundSize"
                inputMode="decimal"
                autoComplete="off"
                placeholder="2m"
                value={draft.roundSize}
                onChange={(e) => set({ roundSize: e.target.value })}
                error={errors.roundSize}
              />
              <SelectField
                label="Currency"
                name="currency"
                options={CURRENCY_OPTIONS}
                value={draft.currency}
                onChange={(e) => {
                  const currency = e.target.value;
                  if (isCurrency(currency)) set({ currency });
                }}
                error={errors.currency}
              />
            </div>
            <TextField
              label="Team size"
              name="teamSize"
              inputMode="numeric"
              autoComplete="off"
              placeholder="8"
              value={draft.teamSize}
              onChange={(e) => set({ teamSize: e.target.value })}
              error={errors.teamSize}
            />
            <div className={s.wide}>
              <SectorPicker
                legend="Sectors"
                name="sectors"
                value={draft.sectors}
                onChange={(sectors) => set({ sectors: sectors.filter(isSector) })}
                max={MAX_LISTING_SECTORS}
                error={errors.sectors}
                disabled={!canEdit || pending}
              />
            </div>
            <TextAreaField
              className={s.wide}
              label="Traction"
              name="traction"
              rows={3}
              maxLength={TRACTION_MAX}
              placeholder="€40K MRR, growing 20% a month; 30 paying customers"
              value={draft.traction}
              onChange={(e) => set({ traction: e.target.value })}
              error={errors.traction}
            />
            <TextField
              label="Contact email"
              name="contactEmail"
              type="email"
              required
              autoComplete="email"
              value={draft.contactEmail}
              onChange={(e) => set({ contactEmail: e.target.value })}
              hint="Shown to investors on your listing."
              error={errors.contactEmail}
            />
            <SelectField
              label="Deck"
              name="deckId"
              options={deckOptions}
              value={draft.deckId}
              onChange={(e) => set({ deckId: e.target.value })}
              hint={
                decks.length > 0 ? (
                  "Signed-in investors can open it while the listing is published. Each view is logged."
                ) : (
                  <>
                    No decks yet. Upload one in <Link href={`/w/${slug}/raise/decks`}>Decks and links</Link>.
                  </>
                )
              }
              error={errors.deckId}
            />
          </fieldset>
          {canEdit ? (
            <div className={s.foot}>
              {result?.ok && !pending ? (
                <span className={s.saved} role="status">
                  {published ? "Saved. Investors see the changes now." : "Saved"}
                </span>
              ) : null}
              {!published ? (
                <Button variant="secondary" disabled={pending} onClick={() => save(false)}>
                  Save draft
                </Button>
              ) : null}
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : published ? "Save changes" : "Publish listing"}
              </Button>
            </div>
          ) : null}
        </form>

        <section className={s.preview} aria-labelledby="listing-preview-title">
          <h2 id="listing-preview-title">How investors see it</h2>
          <p className={s.previewNote}>Each investor also sees a fit score out of 100 from their own thesis.</p>
          <ListingCard
            as="article"
            listing={listingPreview(draft, { workspaceId, publishedAt: published ? (state?.publishedAt ?? null) : null })}
            fit={null}
            deckHref={null}
          />
        </section>
      </div>

      <Dialog open={confirmTakeDown} onClose={() => setConfirmTakeDown(false)} title="Take your listing down?">
        <div className={s.stack}>
          <p>Investors stop seeing it and its deck straight away. It stays saved here, so you can publish it again later.</p>
          <div className={s.foot}>
            <Button variant="secondary" disabled={pending} onClick={() => setConfirmTakeDown(false)}>
              Keep it listed
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await takeDownListingAction(slug);
                  // On success the status line above turns to Draft; only failures need a message.
                  setResult(r.ok ? null : r);
                  setConfirmTakeDown(false);
                })
              }
            >
              {pending ? "Taking down…" : "Take down"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
