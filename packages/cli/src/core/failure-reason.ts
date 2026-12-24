// A reason set inside a sentence that ends it, so one that is itself a sentence leaves no second
// period.
export function withoutFinalPeriod(reason: string): string {
  return reason.endsWith(".") ? reason.slice(0, -1) : reason;
}

// What follows a mention of a profile whose last verify failed: why, and the login that fixes it.
export function reloginAdvice(profile: string, reason: string): string {
  return `${withoutFinalPeriod(reason)}. Run \`mb auth login --profile ${profile}\` to update the token.`;
}
