/** A time box for parsing founder files. Pure: safe for tests. */

/** The parse ran past its time limit. */
export class ParseTimedOut extends Error {
  constructor(readonly limitMs: number) {
    super(`Parsing took longer than ${limitMs} ms`);
    this.name = "ParseTimedOut";
  }
}

/**
 * Resolves with the work's result, or rejects with ParseTimedOut once `limitMs` has passed.
 * The parsers can't be interrupted, so work that loses the race runs on in the background;
 * the unpacked-size check before parsing is what bounds it.
 */
export async function withinTimeLimit<T>(limitMs: number, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ParseTimedOut(limitMs)), limitMs);
  });
  try {
    return await Promise.race([work(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
