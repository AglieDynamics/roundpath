/**
 * Up to two initials for an avatar: the first letters of a name's first two words, or of an
 * email's local part split at dots, dashes and underscores. Punctuation inside a word doesn't
 * split it ("qa-test Founder" is "QF"). Pure; one helper for every avatar in the app.
 */
export function initials(nameOrEmail: string): string {
  const trimmed = nameOrEmail.trim();
  const isEmail = trimmed.includes("@") && !/\s/.test(trimmed);
  const source = isEmail ? (trimmed.split("@")[0] ?? "").replace(/[._-]+/g, " ") : trimmed;
  const letters = source
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? "")
    .join("");
  return letters || "?";
}
