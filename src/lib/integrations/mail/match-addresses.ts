/**
 * Which investor addresses a mailbox may log mail with. Members can edit contact emails on the
 * raise board, so a mailbox only matches addresses its owner confirmed (the connection's
 * match_addresses); a new or changed contact waits for them. Pure.
 */
import { normalizeEmail } from "./addresses";

/** One contact address on the raise board, the investors that use it, and whether the mailbox owner confirmed it. */
export type BoardAddress = { address: string; investors: string[]; confirmed: boolean };

/**
 * The board's contact addresses, normalized and grouped, each with its investors' names in
 * board order. Waiting addresses come first, then confirmed ones, each group by address.
 */
export function boardAddresses(rows: readonly { name: string; contactEmail: string | null }[], confirmed: readonly string[]): BoardAddress[] {
  const yes = new Set(confirmed);
  const byAddress = new Map<string, string[]>();
  for (const row of rows) {
    const address = normalizeEmail(row.contactEmail);
    if (!address) continue;
    const names = byAddress.get(address);
    if (names) names.push(row.name);
    else byAddress.set(address, [row.name]);
  }
  return [...byAddress]
    .map(([address, investors]) => ({ address, investors, confirmed: yes.has(address) }))
    .sort((a, b) => Number(a.confirmed) - Number(b.confirmed) || a.address.localeCompare(b.address));
}

export type MatchAddressChange = {
  /** What to store: the chosen addresses still on the board, normalized, sorted, no repeats. */
  next: string[];
  /** Newly confirmed: mail with these is read again from the start of the window. */
  added: string[];
  /** No longer confirmed, including addresses that have left the board. */
  removed: string[];
};

/** The owner's choice applied to what is stored. Addresses not on the board can't be confirmed. */
export function matchAddressChange(input: {
  current: readonly string[];
  chosen: readonly string[];
  /** The board's contact emails as typed. */
  board: readonly (string | null)[];
}): MatchAddressChange {
  const board = new Set(input.board.map(normalizeEmail).filter((a): a is string => a !== null));
  const next = [...new Set(input.chosen.map(normalizeEmail).filter((a): a is string => a !== null && board.has(a)))].sort();
  const current = new Set(input.current);
  const kept = new Set(next);
  return {
    next,
    added: next.filter((address) => !current.has(address)),
    removed: [...current].filter((address) => !kept.has(address)).sort(),
  };
}
