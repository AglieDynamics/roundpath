"use client";

import { useState, useTransition } from "react";
import { renameWorkspaceAction } from "@/app/(app)/w/[slug]/settings/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import s from "./settings.module.css";

export function WorkspaceNameForm({ slug, name }: { slug: string; name: string }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => setResult(await renameWorkspaceAction(slug, { name: String(data.get("name") ?? "") })));
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? <Alert tone="ok">Workspace name saved.</Alert> : null}
      <TextField
        label="Workspace name"
        name="name"
        className={s.narrow}
        defaultValue={name}
        autoComplete="organization"
        required
        minLength={2}
        maxLength={80}
        error={errors.name}
        hint="Shown to everyone in the workspace. Links don’t change."
      />
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save name"}
        </Button>
      </div>
    </form>
  );
}
