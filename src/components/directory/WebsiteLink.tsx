import s from "./directory.module.css";

/** Opens an investor's website in a new tab. */
export function WebsiteLink({ href, investorName }: { href: string; investorName: string }) {
  return (
    <a className={s.websiteLink} href={href} target="_blank" rel="noopener noreferrer">
      Website<span className="visually-hidden"> of {investorName} (opens in a new tab)</span>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 17 17 7M8 7h9v9" />
      </svg>
    </a>
  );
}
