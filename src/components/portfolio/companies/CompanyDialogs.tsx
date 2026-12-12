"use client";

import { useState } from "react";
import {
  createCompanyAction,
  deleteCompanyAction,
  regenerateUpdateLinkAction,
  setUpdatesEnabledAction,
  updateCompanyAction,
} from "@/app/(app)/w/[slug]/portfolio/companies/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { COMPANY_STAGES, COMPANY_STAGE_LABEL, SECTORS, type CompanyStage } from "@/lib/taxonomy";
import { CopyUpdateLink } from "./CopyUpdateLink";
import s from "./companies.module.css";

export type CompanyFormValues = {
  id: string;
  name: string;
  website: string | null;
  sector: string | null;
  stage: CompanyStage | null;
  country: string | null;
  founderEmail: string | null;
  updatesEnabled: boolean;
  updateUrl: string;
  /** Companies with positions can't be deleted. */
  hasPositions: boolean;
};

function CompanyFields({ company, errors }: { company: CompanyFormValues | null; errors: Record<string, string> }) {
  return (
    <>
      <TextField
        label="Company name"
        name="name"
        required
        maxLength={120}
        defaultValue={company?.name}
        autoComplete="organization"
        error={errors.name}
      />
      <div className={hs.grid2}>
        <TextField
          label="Website"
          name="website"
          inputMode="url"
          defaultValue={company?.website ?? ""}
          placeholder="acme.com"
          hint="Optional"
          error={errors.website}
        />
        <TextField
          label="Country"
          name="country"
          maxLength={80}
          defaultValue={company?.country ?? ""}
          autoComplete="country-name"
          hint="Optional"
          error={errors.country}
        />
      </div>
      <div className={hs.grid2}>
        <SelectField
          label="Sector"
          name="sector"
          defaultValue={company?.sector ?? ""}
          options={[{ value: "", label: "Not set" }, ...SECTORS.map((v) => ({ value: v, label: v }))]}
          error={errors.sector}
        />
        <SelectField
          label="Stage"
          name="stage"
          defaultValue={company?.stage ?? ""}
          options={[{ value: "", label: "Not set" }, ...COMPANY_STAGES.map((v) => ({ value: v, label: COMPANY_STAGE_LABEL[v] }))]}
          error={errors.stage}
        />
      </div>
      <TextField
        label="Founder email"
        name="founderEmail"
        type="email"
        autoComplete="off"
        defaultValue={company?.founderEmail ?? ""}
        placeholder="founder@acme.com"
        hint="Optional. Gets a reminder from the 5th when last month’s update is missing, at most weekly."
        error={errors.founderEmail}
      />
    </>
  );
}

function readCompany(data: FormData) {
  return {
    name: field(data, "name"),
    website: field(data, "website"),
    sector: field(data, "sector"),
    stage: field(data, "stage"),
    country: field(data, "country"),
    founderEmail: field(data, "founderEmail"),
  };
}

function LinkField({ url, companyName }: { url: string; companyName: string }) {
  return (
    <div className={s.linkRow}>
      <TextField label="Update link" name="updateUrl" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
      <CopyUpdateLink url={url} companyName={companyName} fallback="Select the link and copy it instead." />
    </div>
  );
}

function AddCompanyForm({ slug, onDone }: { slug: string; onDone: () => void }) {
  const { pending, failure, errors, run } = useActionForm();
  const [created, setCreated] = useState<{ name: string; url: string } | null>(null);

  if (created) {
    return (
      <div className={hs.form}>
        <Alert tone="ok" title={`${created.name} added`}>
          Send the founder this link. They post a monthly update through it, with no account.
        </Alert>
        <LinkField url={created.url} companyName={created.name} />
        <div className={hs.formActions}>
          <Button onClick={onDone}>Done</Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const input = readCompany(new FormData(e.currentTarget));
        run(
          () => createCompanyAction(slug, input),
          (data) => setCreated({ name: input.name.trim(), url: data.updateUrl }),
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <CompanyFields company={null} errors={errors} />
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Adding…" : "Add company"}
        </Button>
      </div>
    </form>
  );
}

export function AddCompanyButton({
  slug,
  disabled,
  variant = "primary",
}: {
  slug: string;
  disabled: boolean;
  variant?: "primary" | "secondary";
}) {
  return (
    <DialogButton label="Add company" title="Add company" variant={variant} disabled={disabled}>
      {(close) => <AddCompanyForm slug={slug} onDone={close} />}
    </DialogButton>
  );
}

/** The founder update link: copy it, turn it off or on, or replace it so the old one stops working. */
function UpdateLinkSettings({ slug, company }: { slug: string; company: CompanyFormValues }) {
  const toggle = useActionForm();
  const regenerate = useActionForm();
  const [confirming, setConfirming] = useState(false);
  const [url, setUrl] = useState(company.updateUrl);

  return (
    <section className={hs.danger} aria-labelledby={`link-${company.id}`}>
      <h3 id={`link-${company.id}`}>Founder update link</h3>
      {toggle.failure ? <Alert tone="error">{toggle.failure.error}</Alert> : null}
      {regenerate.failure ? <Alert tone="error">{regenerate.failure.error}</Alert> : null}
      {company.updatesEnabled ? (
        <LinkField url={url} companyName={company.name} />
      ) : (
        <p className={hs.sub}>Updates are off: the link refuses updates and no reminders go out.</p>
      )}
      <div className={hs.formActions}>
        {company.updatesEnabled ? (
          confirming ? (
            <>
              <span className={hs.sub}>The old link stops working at once.</span>
              <Button variant="secondary" size="small" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
              <Button
                variant="danger"
                size="small"
                disabled={regenerate.pending}
                onClick={() =>
                  regenerate.run(
                    () => regenerateUpdateLinkAction(slug, company.id),
                    (data) => {
                      setUrl(data.updateUrl);
                      setConfirming(false);
                    },
                  )
                }
              >
                {regenerate.pending ? "Replacing…" : "Replace link"}
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="small" onClick={() => setConfirming(true)}>
              New link
            </Button>
          )
        ) : null}
        <Button
          variant="secondary"
          size="small"
          disabled={toggle.pending}
          onClick={() =>
            toggle.run(
              () => setUpdatesEnabledAction(slug, company.id, !company.updatesEnabled),
              () => undefined,
            )
          }
        >
          {company.updatesEnabled ? "Turn updates off" : "Turn updates on"}
        </Button>
      </div>
    </section>
  );
}

function DeleteCompany({ slug, company, onDone }: { slug: string; company: CompanyFormValues; onDone: () => void }) {
  const { pending, failure, run } = useActionForm();
  const [confirming, setConfirming] = useState(false);
  return (
    <section className={hs.danger} aria-label="Delete company">
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {confirming ? (
        <div className={hs.formActions}>
          <span className={hs.sub}>Delete {company.name} and its updates?</span>
          <Button variant="secondary" size="small" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
          <Button
            variant="danger"
            size="small"
            disabled={pending}
            onClick={() => run(() => deleteCompanyAction(slug, company.id), onDone)}
          >
            {pending ? "Deleting…" : "Delete company"}
          </Button>
        </div>
      ) : (
        <div className={hs.formActions}>
          <Button variant="danger" size="small" onClick={() => setConfirming(true)}>
            Delete company
          </Button>
        </div>
      )}
    </section>
  );
}

function ManageCompany({ slug, company, onDone }: { slug: string; company: CompanyFormValues; onDone: () => void }) {
  const { pending, failure, errors, run } = useActionForm();
  return (
    <>
      <form
        className={hs.form}
        onSubmit={(e) => {
          e.preventDefault();
          const input = readCompany(new FormData(e.currentTarget));
          run(() => updateCompanyAction(slug, company.id, input), onDone);
        }}
      >
        {failure ? <Alert tone="error">{failure.error}</Alert> : null}
        <CompanyFields company={company} errors={errors} />
        <div className={hs.formActions}>
          <Button variant="secondary" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? "Saving…" : "Save company"}
          </Button>
        </div>
      </form>
      <UpdateLinkSettings slug={slug} company={company} />
      {company.hasPositions ? null : <DeleteCompany slug={slug} company={company} onDone={onDone} />}
    </>
  );
}

export function ManageCompanyButton({
  slug,
  company,
  disabled,
  label = "Manage",
}: {
  slug: string;
  company: CompanyFormValues;
  disabled: boolean;
  label?: string;
}) {
  return (
    <DialogButton label={label} title={company.name} size="small" disabled={disabled} accessibleName={`${label} ${company.name}`}>
      {(close) => <ManageCompany slug={slug} company={company} onDone={close} />}
    </DialogButton>
  );
}
