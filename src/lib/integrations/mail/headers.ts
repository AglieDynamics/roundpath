/**
 * Message header values: finding one by name and turning a subject into a one-line outreach
 * summary. Only headers are ever read; bodies never reach RoundPath. Pure.
 */

export type MessageHeader = { name: string; value: string };

/** Longest summary kept from a subject line. */
export const SUMMARY_MAX_LENGTH = 300;
export const NO_SUBJECT = "No subject";

/** The first header with this name (names are case-insensitive), or null. */
export function headerValue(headers: readonly MessageHeader[], name: string): string | null {
  const wanted = name.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === wanted)?.value ?? null;
}

const ENCODED_WORD = /=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g;
/** Whitespace between two encoded words is not part of the text (RFC 2047, section 6.2). */
const BETWEEN_ENCODED_WORDS = /(\?=)\s+(?==\?)/g;

function decoderFor(charset: string): TextDecoder | null {
  try {
    return new TextDecoder(charset);
  } catch (error) {
    // An unknown charset label: the word is kept as it arrived.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

function qBytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const hex = text.slice(i + 1, i + 3);
    if (ch === "=" && /^[0-9a-fA-F]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(ch === "_" ? 0x20 : text.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** Decodes MIME encoded words ("=?UTF-8?B?…?=", "=?ISO-8859-1?Q?…?=") in a header value. */
export function decodeEncodedWords(value: string): string {
  return value.replace(BETWEEN_ENCODED_WORDS, "$1").replace(ENCODED_WORD, (word, charset: string, encoding: string, text: string) => {
    // RFC 2231 allows a language after the charset: "UTF-8*en".
    const decoder = decoderFor(charset.split("*")[0] ?? charset);
    if (!decoder) return word;
    const bytes = encoding.toUpperCase() === "B" ? Buffer.from(text, "base64") : qBytes(text);
    return decoder.decode(bytes);
  });
}

/** A subject as an outreach summary: decoded, on one line, trimmed and capped. */
export function subjectSummary(subject: string | null | undefined): string {
  const line = decodeEncodedWords(subject ?? "").replace(/\s+/g, " ").trim();
  if (!line) return NO_SUBJECT;
  return line.length > SUMMARY_MAX_LENGTH ? `${line.slice(0, SUMMARY_MAX_LENGTH - 1).trimEnd()}…` : line;
}
