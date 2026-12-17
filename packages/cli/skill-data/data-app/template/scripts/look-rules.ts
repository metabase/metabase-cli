import type { LookSeeds } from "../src/kit/palette";
import type { Finding } from "./design-rules";
import { brandOf, instanceOf, lookFromInstance } from "./instance-look";

export const LOOK_FILE = "src/look.ts";

function lookKeys(look: LookSeeds): (keyof LookSeeds)[] {
  return Object.keys(look).filter((key): key is keyof LookSeeds => key in look);
}

// The look the instance gives, or why BRIEF.md's Instance or Brand line can't say.
function instanceLookOf(brief: string | null): LookSeeds | string {
  try {
    return lookFromInstance(instanceOf(brief), brandOf(brief));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function checkLook(seeds: LookSeeds, text: string, brief: string | null): Finding[] {
  const line = text.split("\n").findIndex((row) => row.startsWith("export const look")) + 1;
  const finding = (message: string): Finding[] => [
    { file: LOOK_FILE, line, rule: "look", message },
  ];
  const expected = instanceLookOf(brief);
  if (typeof expected === "string") {
    return finding(
      `BRIEF.md's Instance or Brand line isn't what \`npm run brief\` wrote: ${expected}`,
    );
  }
  const changed = lookKeys(expected).filter(
    (key) => JSON.stringify(seeds[key]) !== JSON.stringify(expected[key]),
  );
  return changed.length === 0
    ? []
    : finding(`It isn't the look the instance gives: ${changed.join(", ")} changed.`);
}
