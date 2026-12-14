"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { closeOfferAction, createOfferAction, inviteToOfferAction } from "@/app/(app)/w/[slug]/portfolio/coinvest/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox, SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { CURRENCIES } from "@/lib/taxonomy";

export type DealOption = { id: string; label: string; name: string; currency: string };

export function OfferForm({
  slug,
  deals,
  defaultDealId,
  today,
}: {
  slug: string;
  deals: DealOption[];
  defaultDealId: string;
  today: string;
}) {
  const router = useRouter();
  const { pending, failure, errors, run } = useActionForm();
  const [dealId, setDealId] = useState(defaultDealId);
  const deal = deals.find((d) => d.id === dealId) ?? deals[0]!;
  const [currency, setCurrency] = useState(deal.currency);

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () =>
            createOfferAction(slug, {
              dealId: deal.id,
              title: field(data, "title"),
              summary: field(data, "summary"),
              allocation: field(data, "allocation"),
              minimumTicket: field(data, "minimumTicket"),
              currency,
              deadline: field(data, "deadline"),
            }),
          ({ offerId }) => router.push(`/w/${slug}/portfolio/coinvest/${offerId}`),
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <SelectField
        label="Deal"
        name="dealId"
        value={deal.id}
        onChange={(e) => {
          const next = deals.find((d) => d.id === e.currentTarget.value);
          if (next) {
            setDealId(next.id);
            setCurrency(next.currency);
          }
        }}
        options={deals.map((d) => ({ value: d.id, label: d.label }))}
        error={errors.dealId}
      />
      <TextField
        key={`title-${deal.id}`}
        label="Title"
        name="title"
        required
        maxLength={160}
        defaultValue={`${deal.name} co-investment`}
        error={errors.title}
      />
      <TextAreaField
        label="Summary"
        name="summary"
        required
        maxLength={4000}
        rows={8}
        hint="What the people you invite see: the company, the round, your thesis and the terms you can share."
        error={errors.summary}
      />
      <div className={hs.grid2}>
        <TextField
          label={`Allocation (${currency})`}
          name="allocation"
          inputMode="decimal"
          placeholder="500k"
          hint="Optional: how much you can offer in total."
          error={errors.allocation}
        />
        <TextField
          label={`Minimum ticket (${currency})`}
          name="minimumTicket"
          inputMode="decimal"
          placeholder="25k"
          hint="Optional"
          error={errors.minimumTicket}
        />
        <SelectField
          label="Currency"
          name="currency"
          value={currency}
          onChange={(e) => setCurrency(e.currentTarget.value)}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          error={errors.currency}
        />
        <TextField label="Deadline" name="deadline" type="date" min={today} hint="Optional: responses close after this day." error={errors.deadline} />
      </div>
      <div className={hs.formActions}>
        <ButtonLink href={`/w/${slug}/portfolio/coinvest`} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : "Create offer"}
        </Button>
      </div>
    </form>
  );
}

export function InviteForm({
  slug,
  offerId,
  lps,
  disabled,
}: {
  slug: string;
  offerId: string;
  /** LPs not invited to this offer yet. */
  lps: { id: string; name: string; email: string }[];
  disabled: boolean;
}) {
  const { pending, failure, errors, run } = useActionForm();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [others, setOthers] = useState("");
  const [done, setDone] = useState<string | null>(null);

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        setDone(null);
        run(
          () => inviteToOfferAction(slug, offerId, { lpIds: [...chosen], others }),
          (r) => {
            setChosen(new Set());
            setOthers("");
            setDone(
              `${r.invited} ${r.invited === 1 ? "invitation" : "invitations"} queued${r.alreadyInvited > 0 ? `; ${r.alreadyInvited} already invited` : ""}.`,
            );
          },
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {done ? <Alert tone="ok">{done}</Alert> : null}
      {lps.length > 0 ? (
        <fieldset className={hs.fieldset}>
          <legend>Your LPs</legend>
          <div className={hs.choice}>
            {lps.map((lp) => (
              <Checkbox
                key={lp.id}
                label={`${lp.name} (${lp.email})`}
                checked={chosen.has(lp.id)}
                disabled={disabled}
                onChange={(e) => {
                  const checked = e.currentTarget.checked;
                  setChosen((current) => {
                    const next = new Set(current);
                    if (checked) next.add(lp.id);
                    else next.delete(lp.id);
                    return next;
                  });
                }}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      <TextAreaField
        label="Other co-investors"
        name="others"
        rows={4}
        value={others}
        onChange={(e) => setOthers(e.currentTarget.value)}
        placeholder={"Ada Lovelace <ada@fund.com>\nbob@angels.com"}
        hint="One per line: a name and email in angle brackets, or just the email."
        error={errors.others}
        disabled={disabled}
      />
      <div className={hs.formActions}>
        <Button type="submit" disabled={disabled || pending || (chosen.size === 0 && others.trim() === "")} aria-busy={pending}>
          {pending ? "Inviting…" : "Send invitations"}
        </Button>
      </div>
    </form>
  );
}

export function CloseOfferButton({ slug, offerId, disabled }: { slug: string; offerId: string; disabled: boolean }) {
  const { pending, failure, run } = useActionForm();
  return (
    <DialogButton label="Close offer" title="Close this offer" variant="secondary" disabled={disabled}>
      {(close) => (
        <div className={hs.form}>
          {failure ? <Alert tone="error">{failure.error}</Alert> : null}
          <p>Close the offer? Invite links then say it has closed and no one can change their response. The responses stay here.</p>
          <div className={hs.formActions}>
            <Button variant="secondary" onClick={close}>
              Keep it open
            </Button>
            <Button variant="danger" disabled={pending} aria-busy={pending} onClick={() => run(() => closeOfferAction(slug, offerId), close)}>
              {pending ? "Closing…" : "Close offer"}
            </Button>
          </div>
        </div>
      )}
    </DialogButton>
  );
}
