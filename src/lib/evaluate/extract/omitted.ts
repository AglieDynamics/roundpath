/** How the readers word the parts of a file their limits leave out. Pure: safe for tests. */
import { integer } from "@/lib/format";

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
