"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addCommitmentAction,
  createLpAction,
  deleteCommitmentAction,
  deleteLpAction,
  invitePortalAction,
  revokePortalAction,
  updateCommitmentAction,
  updateLpAction,
} from "@/app/(app)/w/[slug]/portfolio/lps/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { isoDate, moneyExact } from "@/lib/format";
import { INVITE_TTL_DAYS, LP_KINDS, LP_KIND_LABEL, type LpKind, type PortalState } from "@/lib/lp/rules";

type Variant = "primary" | "secondary" | "ghost";
export type LpValues = { id: string; name: string; email: string; kind: LpKind };

// ---------- LP ----------

function LpForm({ slug, lp, onDone }: { slug: string; lp: LpValues | null; onDone: () => void }) {
  const router = useRouter();
  const { pending, failure, errors, run } = useActionForm();
  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const input = { name: field(data, "name"), email: field(data, "email"), kind: field(data, "kind") };
        if (lp) {
          run(() => updateLpAction(slug, lp.id, input), onDone);
        } else {
          run(
            () => createLpAction(slug, input),
            ({ lpId }) => {
              onDone();
              router.push(`/w/${slug}/portfolio/lps/${lpId}`);
            },
          );
        }
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField label="Name" name="name" required maxLength={160} autoComplete="off" defaultValue={lp?.name} error={errors.name} />
      <TextField
        label="Email"
        name="email"
        type="email"
        required
        autoComplete="off"
        defaultValue={lp?.email}
        hint={
          lp
            ? "Notices, statements and the portal invite go here. Changing it ends portal access until you invite the new address."
            : "Notices, statements and the portal invite go here."
        }
        error={errors.email}
      />
      <SelectField
        label="Kind"
        name="kind"
        defaultValue={lp?.kind ?? "individual"}
        options={LP_KINDS.map((k) => ({ value: k, label: LP_KIND_LABEL[k] }))}
        error={errors.kind}
      />
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : lp ? "Save LP" : "Add LP"}
        </Button>
      </div>
    </form>
  );
}

export function LpFormButton({
  slug,
  lp,
  disabled,
  variant = "primary",
}: {
  slug: string;
  lp: LpValues | null;
  disabled: boolean;
  variant?: Variant;
}) {
  return (
    <DialogButton label={lp ? "Edit LP" : "Add LP"} title={lp ? `Edit ${lp.name}` : "Add an LP"} variant={variant} disabled={disabled}>
      {(close) => <LpForm slug={slug} lp={lp} onDone={close} />}
    </DialogButton>
  );
}

export function DeleteLpButton({ slug, lp, disabled }: { slug: string; lp: { id: string; name: string }; disabled: boolean }) {
  const router = useRouter();
  const { pending, failure, run } = useActionForm();
  return (
    <DialogButton label="Delete LP" title={`Delete ${lp.name}`} variant="ghost" disabled={disabled}>
      {(close) => (
        <div className={hs.form}>
          {failure ? <Alert tone="error">{failure.error}</Alert> : null}
          <p>
            Delete {lp.name} and their commitments? This only works while they have no calls, distributions or statements on record.
          </p>
          <div className={hs.formActions}>
            <Button variant="secondary" onClick={close}>
              Keep them
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                run(
                  () => deleteLpAction(slug, lp.id),
                  () => {
                    close();
                    router.push(`/w/${slug}/portfolio/lps`);
                  },
                )
              }
            >
              {pending ? "Deleting…" : "Delete LP"}
            </Button>
          </div>
        </div>
      )}
    </DialogButton>
  );
}

// ---------- commitments ----------

export type VehicleChoice = { id: string; name: string; currency: string };
export type CommitmentValues = { id: string; vehicleName: string; currency: string; amount: number; committedOn: string };

function CommitmentForm({
  slug,
  lpId,
  vehicles,
  commitment,
  onDone,
}: {
  slug: string;
  lpId: string;
  vehicles: VehicleChoice[];
  commitment: CommitmentValues | null;
  onDone: () => void;
}) {
  const { pending, failure, errors, run } = useActionForm();
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? "");
  const currency = commitment?.currency ?? vehicles.find((v) => v.id === vehicleId)?.currency ?? "EUR";
  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const values = { amount: field(data, "amount"), committedOn: field(data, "committedOn") };
        run(
          () => (commitment ? updateCommitmentAction(slug, commitment.id, values) : addCommitmentAction(slug, lpId, { ...values, vehicleId })),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {commitment ? (
        <p>Commitment to {commitment.vehicleName}.</p>
      ) : (
        <SelectField
          label="Vehicle"
          name="vehicleId"
          value={vehicleId}
          onChange={(e) => setVehicleId(e.currentTarget.value)}
          options={vehicles.map((v) => ({ value: v.id, label: `${v.name} (${v.currency})` }))}
          error={errors.vehicleId}
        />
      )}
      <div className={hs.grid2}>
        <TextField
          label={`Amount (${currency})`}
          name="amount"
          inputMode="decimal"
          required
          placeholder="500k"
          defaultValue={commitment ? String(commitment.amount) : ""}
          error={errors.amount}
        />
        <TextField
          label="Committed on"
          name="committedOn"
          type="date"
          required
          max={isoDate(new Date())}
          defaultValue={commitment?.committedOn}
          error={errors.committedOn}
        />
      </div>
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : commitment ? "Save commitment" : "Add commitment"}
        </Button>
      </div>
    </form>
  );
}

export function AddCommitmentButton({
  slug,
  lpId,
  vehicles,
  disabled,
}: {
  slug: string;
  lpId: string;
  vehicles: VehicleChoice[];
  disabled: boolean;
}) {
  return (
    <DialogButton label="Add commitment" title="Add a commitment" variant="secondary" size="small" disabled={disabled || vehicles.length === 0}>
      {(close) => <CommitmentForm slug={slug} lpId={lpId} vehicles={vehicles} commitment={null} onDone={close} />}
    </DialogButton>
  );
}

export function CommitmentActions({
  slug,
  lpId,
  commitment,
  disabled,
}: {
  slug: string;
  lpId: string;
  commitment: CommitmentValues;
  disabled: boolean;
}) {
  const { pending, failure, run } = useActionForm();
  return (
    <span className={hs.rowActions}>
      <DialogButton
        label="Edit"
        title="Edit commitment"
        size="small"
        variant="ghost"
        disabled={disabled}
        accessibleName={`Edit commitment to ${commitment.vehicleName}`}
      >
        {(close) => <CommitmentForm slug={slug} lpId={lpId} vehicles={[]} commitment={commitment} onDone={close} />}
      </DialogButton>
      <DialogButton
        label="Remove"
        title="Remove commitment"
        size="small"
        variant="ghost"
        disabled={disabled}
        accessibleName={`Remove commitment to ${commitment.vehicleName}`}
      >
        {(close) => (
          <div className={hs.form}>
            {failure ? <Alert tone="error">{failure.error}</Alert> : null}
            <p>
              Remove the {moneyExact(commitment.amount, commitment.currency)} commitment to {commitment.vehicleName}? This only works
              while the LP has no calls or distributions in that vehicle.
            </p>
            <div className={hs.formActions}>
              <Button variant="secondary" onClick={close}>
                Keep it
              </Button>
              <Button variant="danger" disabled={pending} aria-busy={pending} onClick={() => run(() => deleteCommitmentAction(slug, commitment.id), close)}>
                {pending ? "Removing…" : "Remove commitment"}
              </Button>
            </div>
          </div>
        )}
      </DialogButton>
    </span>
  );
}

// ---------- portal access ----------

export function PortalAccess({
  slug,
  lp,
  state,
  disabled,
}: {
  slug: string;
  lp: { id: string; name: string; email: string };
  state: PortalState;
  disabled: boolean;
}) {
  const invite = useActionForm();
  const revoke = useActionForm();
  const [sentTo, setSentTo] = useState<string | null>(null);
  return (
    <div className={hs.form}>
      {invite.failure ? <Alert tone="error">{invite.failure.error}</Alert> : null}
      {sentTo ? <Alert tone="ok">Invite queued for {sentTo}. The link works for {INVITE_TTL_DAYS} days.</Alert> : null}
      <div className={hs.formActions}>
        {state !== "active" ? (
          <Button
            variant={state === "none" ? "primary" : "secondary"}
            disabled={disabled || invite.pending}
            aria-busy={invite.pending}
            onClick={() => invite.run(() => invitePortalAction(slug, lp.id), (data) => setSentTo(data.email))}
          >
            {invite.pending ? "Sending…" : state === "none" ? "Invite to the portal" : "Send a new invite"}
          </Button>
        ) : null}
        {state !== "none" ? (
          <DialogButton label={state === "active" ? "Revoke access" : "Cancel invite"} title="Revoke portal access" variant="ghost" disabled={disabled}>
            {(close) => (
              <div className={hs.form}>
                {revoke.failure ? <Alert tone="error">{revoke.failure.error}</Alert> : null}
                <p>
                  {lp.name} loses access to the portal and any open invite link stops working. Their records stay; you can invite them again
                  later.
                </p>
                <div className={hs.formActions}>
                  <Button variant="secondary" onClick={close}>
                    Keep access
                  </Button>
                  <Button
                    variant="danger"
                    disabled={revoke.pending}
                    aria-busy={revoke.pending}
                    onClick={() =>
                      revoke.run(
                        () => revokePortalAction(slug, lp.id),
                        () => {
                          setSentTo(null);
                          close();
                        },
                      )
                    }
                  >
                    {revoke.pending ? "Revoking…" : "Revoke access"}
                  </Button>
                </div>
              </div>
            )}
          </DialogButton>
        ) : null}
      </div>
    </div>
  );
}
