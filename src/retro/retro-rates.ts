/** Dollars per million tokens: fresh input, cache read, cache write (5 min), output. */
export type Rate = [fresh: number, cacheRead: number, cacheWrite: number, output: number];

/** A dated price list. A model id matches the longest key it starts with (`claude-x-1-20260101`). */
export interface RateCard {
  date: string;
  source: string;
  rates: Record<string, Rate>;
}

/**
 * Anthropic's published API prices. Input and output per model, and cache reads where a price is
 * given (Opus 5.5, Fable 5.2, Sonnet 5.5); the rest use the published multipliers: cache reads
 * 0.1× input, cache writes 1.25× input. Override or extend with `retro.prices` in the config.
 */
export const RATE_CARD: RateCard = {
  date: "2026-11-03",
  source: "Anthropic API pricing (Claude API reference, 2026-11-03)",
  rates: {
    "claude-fable-5-2": [8, 0.2, 10, 40],
    "claude-fable-5-1": [10, 1, 12.5, 50],
    "claude-fable-5": [10, 1, 12.5, 50],
    "claude-opus-5-5": [4, 0.2, 5, 20],
    "claude-opus-5": [5, 0.5, 6.25, 25],
    "claude-opus-4-8": [5, 0.5, 6.25, 25],
    "claude-opus-4-7": [5, 0.5, 6.25, 25],
    "claude-opus-4-6": [5, 0.5, 6.25, 25],
    "claude-sonnet-5-5": [2, 0.1, 2.5, 10],
    "claude-sonnet-5": [2, 0.2, 2.5, 10],
    "claude-sonnet-4-6": [3, 0.3, 3.75, 15],
    "claude-haiku-5-5": [0.1, 0.01, 0.125, 0.5],
    "claude-haiku-4-5": [1, 0.1, 1.25, 5],
  },
};

/** The rate for a model id, or `undefined`: the model is unpriced, never $0. */
export function rateOf(card: RateCard, model: string): Rate | undefined {
  const key = Object.keys(card.rates)
    .filter((k) => model === k || model.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  return key === undefined ? undefined : card.rates[key];
}
