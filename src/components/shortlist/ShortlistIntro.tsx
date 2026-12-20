import { authHrefs } from "@/components/site/SignInNotice";
import { ButtonLink } from "@/components/ui/Button";
import { integer } from "@/lib/format";
import s from "./shortlist.module.css";

const points = (limit: number): [title: string, text: string][] => [
  ["Save from Match or the directory", `One click on any investor card keeps it here, up to ${integer(limit)} on the free plan.`],
  ["Track every conversation", "Mark each investor To contact, Contacted, Meeting or Passed, and keep a note on each."],
  ["Take it with you", "Export the list to CSV for a spreadsheet or your own CRM."],
  ["Move it into your round", "Add shortlisted investors to your Raise pipeline with their Match score and reasons."],
];

/** What the shortlist does, for signed-out visitors. */
export function ShortlistIntro({ limit }: { limit: number }) {
  const { signIn, signUp } = authHrefs("/shortlist");
  return (
    <section className={s.intro} aria-labelledby="shortlist-intro">
      <h2 id="shortlist-intro">Sign in to keep a shortlist</h2>
      <ul className={s.points}>
        {points(limit).map(([title, text]) => (
          <li key={title}>
            <b>{title}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <div className={s.introActions}>
        <ButtonLink href={signIn}>Sign in</ButtonLink>
        <ButtonLink href={signUp} variant="secondary">
          Create a free account
        </ButtonLink>
      </div>
    </section>
  );
}
