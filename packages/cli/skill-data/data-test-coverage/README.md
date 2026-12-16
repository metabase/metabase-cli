# data-test-coverage

An agent skill and the gate it works toward. Agents read `SKILL.md`; this file is for whoever maintains or moves the folder.

| File             | What                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `SKILL.md`       | The loop: coverage, plan, write, run, fix, until the gate exits 0. Plain Markdown, so any agent harness can load it.         |
| `gate.mjs`       | The gate. Calls `mb data-app get`, `mb test coverage --full`, `mb transform list` and `mb test run`, and sets the exit code. |
| `depth.mjs`      | The depth floor: pure functions of a coverage entity and its test bodies.                                                    |
| `depth.test.mjs` | Pins each depth rule. `npx vitest run packages/cli/skill-data/data-test-coverage` from the repository root.                  |
| `lint.mjs`       | The can't-fail lint: pure functions of a test body, its entity and, for a transform, its target table.                       |
| `lint.test.mjs`  | Pins each lint rule, and the shapes the error rules must not flag.                                                           |

The folder stands alone. It needs Node 20.6 or later and an `mb` with `mb test coverage`, on PATH or named with `--mb`, and imports nothing outside itself apart from `vitest` in its test. Moving it means moving the folder, the test glob in `vitest.workspace.ts`, and the line in `packages/cli/package.json` `files` that keeps the test out of the npm package. The CLI ships the rest as a skill because it sits in `skill-data/`, and `core/skills.test.ts` pins its `requires` list.
