import type { ComponentProps, ReactNode } from "react";
import s from "./ui.module.css";

type Common = { label: ReactNode; name: string; error?: string; hint?: ReactNode; className?: string };

function describedBy(name: string, error?: string, hint?: ReactNode) {
  return [error ? `${name}-error` : "", hint ? `${name}-hint` : ""].filter(Boolean).join(" ") || undefined;
}

function Messages({ name, error, hint }: { name: string; error?: string; hint?: ReactNode }) {
  return (
    <>
      {hint ? (
        <span id={`${name}-hint`} className={s.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${name}-error`} className={s.error}>
          {error}
        </span>
      ) : null}
    </>
  );
}

export function TextField({ label, name, error, hint, className, ...input }: Common & Omit<ComponentProps<"input">, "name">) {
  return (
    <label className={[s.field, className].filter(Boolean).join(" ")}>
      {label}
      <input
        name={name}
        id={input.id ?? name}
        className={s.control}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, error, hint)}
        {...input}
      />
      <Messages name={name} error={error} hint={hint} />
    </label>
  );
}

/** A file input styled like the other controls: a "Choose file" button and the chosen file's name. */
export function FileField({ label, name, error, hint, className, ...input }: Common & Omit<ComponentProps<"input">, "name" | "type">) {
  return (
    <label className={[s.field, className].filter(Boolean).join(" ")}>
      {label}
      <input
        type="file"
        name={name}
        id={input.id ?? name}
        className={`${s.control} ${s.file}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, error, hint)}
        {...input}
      />
      <Messages name={name} error={error} hint={hint} />
    </label>
  );
}

export function SelectField({
  label,
  name,
  error,
  hint,
  className,
  options,
  ...select
}: Common & Omit<ComponentProps<"select">, "name"> & { options: readonly { value: string; label: string }[] }) {
  return (
    <label className={[s.field, className].filter(Boolean).join(" ")}>
      {label}
      <select
        name={name}
        id={select.id ?? name}
        className={s.control}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, error, hint)}
        {...select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Messages name={name} error={error} hint={hint} />
    </label>
  );
}

export function TextAreaField({ label, name, error, hint, className, ...area }: Common & Omit<ComponentProps<"textarea">, "name">) {
  return (
    <label className={[s.field, className].filter(Boolean).join(" ")}>
      {label}
      <textarea
        name={name}
        id={area.id ?? name}
        className={s.control}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, error, hint)}
        {...area}
      />
      <Messages name={name} error={error} hint={hint} />
    </label>
  );
}

export function Checkbox({ label, ...input }: { label: ReactNode } & ComponentProps<"input">) {
  return (
    <label className={s.check}>
      <input type="checkbox" {...input} />
      {label}
    </label>
  );
}
