/** How the readers cut long text and word the parts of a file their limits leave out. Pure: safe for tests. */
import { integer } from "@/lib/format";

/**
 * `text` with runs of whitespace collapsed and the ends trimmed, cut to `limit` characters and
 * marked with an ellipsis when longer. Only the first `2 * limit` characters are looked at (the
 * rest is cut unread), so a huge string costs no more than a long one: one shared string can
 * sit in millions of cells. `escape` runs on the collapsed text before it is cut.
 */
export function collapsed(text: string, limit: number, escape: (flat: string) => string = (flat) => flat): string {
  const scanned = text.length > 2 * limit ? text.slice(0, 2 * limit) : text;
  const flat = escape(scanned.replace(/\s+/g, " ").trim());
  return flat.length > limit || scanned.length < text.length ? `${flat.slice(0, limit)}…` : flat;
}

/** "row 501" or "rows 501 to 2,000"; `name` turns a number into its label, such as a column letter. */
export function numbered(unit: string, first: number, last: number, name: (n: number) => string = integer): string {
  return first === last ? `${unit} ${name(first)}` : `${unit}s ${name(first)} to ${name(last)}`;
}

/** "Rows 501 to 600 of sheet Data, over the reader’s limit of 500 rows a sheet." */
export function overLimit(part: string, limit: number, unit: string, per: string): string {
  return `${part.charAt(0).toUpperCase()}${part.slice(1)}, over the reader’s limit of ${integer(limit)} ${unit} a ${per}.`;
}

/** The context line that tells the reader what was left out, or nothing when the file was read whole. */
export function omittedContext(omitted: readonly string[]): string {
  return omitted.length === 0 ? "" : ` Left out: ${omitted.join(" ")}`;
}
