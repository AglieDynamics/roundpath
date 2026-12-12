/** Up to two initials for an avatar, from a name or an email address. */
export function initials(nameOrEmail: string): string {
  const words = nameOrEmail.split("@")[0]?.split(/[\s._-]+/).filter(Boolean) ?? [];
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
}
