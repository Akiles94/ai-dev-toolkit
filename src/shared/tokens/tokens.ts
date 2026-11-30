/**
 * Tokens estimated as characters / 4. Not any model's tokenizer: an approximation that is the
 * same on every machine and needs no dependency, enough to see a file grow and stop it.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
