/**
 * Email addresses from message headers, lower-cased so they compare with the contact emails
 * on the raise board. Pure.
 */

const ADDRESS = /^[^\s@<>()[\]",;:\\]+@[^\s@<>()[\]",;:\\]+$/;

/** A trimmed, lower-cased address, or null when the value isn't one. */
export function normalizeEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const email = value.trim().toLowerCase();
  return ADDRESS.test(email) ? email : null;
}

/**
 * Addresses in an RFC 5322 address list such as a From, To or Cc header, in order and without
 * repeats. Display names may hold commas inside quotes, comments sit in parentheses and groups
 * ("Partners: a@fund.com, b@fund.com;") are flattened; anything that isn't an address is dropped.
 */
export function parseAddressList(header: string | null | undefined): string[] {
  if (!header) return [];
  const found: string[] = [];
  /** Characters outside quotes, comments and angle brackets: a bare address, maybe after a group name. */
  let bare = "";
  /** The inside of the latest <…>, which is the address when a display name is present. */
  let angle: string | null = null;
  let inQuote = false;
  let inAngle = false;
  let commentDepth = 0;
  let escaped = false;

  const flush = () => {
    const email = normalizeEmail(angle ?? bare.slice(bare.lastIndexOf(":") + 1));
    if (email && !found.includes(email)) found.push(email);
    bare = "";
    angle = null;
  };

  for (const ch of header) {
    if (escaped) {
      escaped = false;
    } else if (inQuote || commentDepth > 0) {
      if (ch === "\\") escaped = true;
      else if (inQuote && ch === '"') inQuote = false;
      else if (!inQuote && ch === "(") commentDepth++;
      else if (!inQuote && ch === ")") commentDepth--;
    } else if (inAngle) {
      if (ch === ">") inAngle = false;
      else angle += ch;
    } else if (ch === '"') {
      inQuote = true;
    } else if (ch === "(") {
      commentDepth = 1;
    } else if (ch === "<") {
      inAngle = true;
      angle = "";
    } else if (ch === "," || ch === ";") {
      flush();
    } else {
      bare += ch;
    }
  }
  flush();
  return found;
}
