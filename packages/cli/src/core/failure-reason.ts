// A reason set inside a sentence that ends it, so one that is itself a sentence leaves no second
// period.
export function withoutFinalPeriod(reason: string): string {
  return reason.endsWith(".") ? reason.slice(0, -1) : reason;
}

// What follows a mention of a profile whose last verify failed: why, and the login that fixes it, once.
// A refused refresh's reason names that login itself. The closing backtick keeps a profile's command
// from matching that of one whose name it begins.
export function reloginAdvice(profile: string, reason: string): string {
  const login = `\`mb auth login --profile ${profile}\``;
  const why = `${withoutFinalPeriod(reason)}.`;
  return reason.includes(login) ? why : `${why} Run ${login} to update the token.`;
}
