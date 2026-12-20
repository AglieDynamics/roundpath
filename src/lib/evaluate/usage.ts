/** Token usage of the Claude calls behind one draft, for the evaluations.usage column. Pure. */

export type CallStep = "claims" | "intake" | "scoring";

export type CallUsage = {
  step: CallStep;
  /** The model that answered (a server-side fallback can differ from the one asked for). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
};

/** Totals and per-step token counts, e.g. { calls: 3, input_tokens: ..., scoring_output_tokens: ... }. */
export function summariseUsage(calls: readonly CallUsage[]): Record<string, number> {
  const out: Record<string, number> = {
    calls: calls.length,
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
  const add = (key: string, n: number) => {
    out[key] = (out[key] ?? 0) + n;
  };
  for (const c of calls) {
    add("input_tokens", c.inputTokens);
    add("output_tokens", c.outputTokens);
    add("cache_creation_input_tokens", c.cacheCreationInputTokens);
    add("cache_read_input_tokens", c.cacheReadInputTokens);
    add(`${c.step}_input_tokens`, c.inputTokens);
    add(`${c.step}_output_tokens`, c.outputTokens);
  }
  return out;
}

/** The models that served the calls, in first-use order: "claude-opus-5-5" or "a, b". */
export function servedModels(calls: readonly CallUsage[], requested: string): string {
  const models = [...new Set(calls.map((c) => c.model))];
  return models.length > 0 ? models.join(", ") : requested;
}
