import { ButtonLink } from "@/components/ui/Button";
import s from "./site.module.css";

/** Sign-in and sign-up links that return to `next`, e.g. "/match?stage=seed". */
export function authHrefs(next: string): { signIn: string; signUp: string } {
  const encoded = encodeURIComponent(next);
  return { signIn: `/sign-in?next=${encoded}`, signUp: `/sign-up?next=${encoded}` };
}

/** Shown to signed-out visitors above a list they could save from. */
export function SignInNotice({ next }: { next: string }) {
  const { signIn, signUp } = authHrefs(next);
  return (
    <div className={s.notice}>
      <p>Sign in to save investors to a shortlist and add them to your round pipeline. It’s free.</p>
      <div className={s.noticeActions}>
        <ButtonLink href={signIn} variant="secondary" size="small">
          Sign in
        </ButtonLink>
        <ButtonLink href={signUp} size="small">
          Create account
        </ButtonLink>
      </div>
    </div>
  );
}
