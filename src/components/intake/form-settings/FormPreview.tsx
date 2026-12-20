import { BASE_FIELDS } from "@/lib/intake/fields";
import s from "./form-settings.module.css";

/** What the hosted form would look like for this workspace, for the plan wall. */
export function FormPreview({ investorName, link }: { investorName: string; link: string }) {
  return (
    <div className={s.mock}>
      <p className={s.muted}>{link}</p>
      <h3>Apply to {investorName}</h3>
      <div className={s.mockFields}>
        {BASE_FIELDS.map((field) => (
          <span key={field.key} className={s.mockField}>
            {field.label}
            <i aria-hidden="true" />
          </span>
        ))}
      </div>
    </div>
  );
}
