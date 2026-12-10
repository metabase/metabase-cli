import { assert, describe, expect, it } from "vitest";

import main from "./main";
import { resolveCitty } from "./runtime/citty";
import { getMetabaseAugment } from "./runtime/command-augment";

describe("root command groups", () => {
  it("place every registered command in exactly one group", async () => {
    const augment = getMetabaseAugment(main);
    const subCommands = await resolveCitty(main.subCommands);
    assert(augment !== null, "expected the root to carry an augment");
    assert(subCommands !== undefined, "expected the root to have subcommands");

    const grouped = augment.commandGroups.flatMap((group) => group.commands);
    expect(grouped.toSorted()).toEqual(Object.keys(subCommands).toSorted());
  });
});
