# data-test-coverage

An agent skill and the gate it works toward. Agents read `SKILL.md`; this file is for whoever maintains or moves the folder. The test files live only in the repository: the npm package leaves them out.

| File                    | What                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SKILL.md`              | The loop: coverage, plan, write, run, fix, until the gate exits 0. Plain Markdown, so any agent harness can load it.                                                                 |
| `gate.mjs`              | The gate. Calls `mb data-app get`, `mb test coverage --full`, `mb transform list`, `mb test run` and, with `--folder`, `mb serialization test` and `mb eid`, and sets the exit code. |
| `depth.mjs`             | The depth floor: pure functions of a coverage entity and its test bodies.                                                                                                            |
| `lint.mjs`              | The can't-fail lint: pure functions of a test body, its entity and, for a transform, its target table.                                                                               |
| `depth.test.mjs`        | Pins each depth rule. `npx vitest run packages/cli/skill-data/data-test-coverage` from the repository root runs every test of the folder.                                            |
| `lint.test.mjs`         | Pins each lint rule, and the shapes the error rules must not flag.                                                                                                                   |
| `gate.test.mjs`         | Runs `gate.mjs` as a process against `gate.test-stub-mb.mjs`, and pins its exit codes, its calls to `mb` and its output.                                                             |
| `gate.test-stub-mb.mjs` | A stand-in `mb` that answers each call from a scenario file and logs its arguments.                                                                                                  |

The folder stands alone. It needs Node 20.6 or later and an `mb` with `mb test coverage`, on PATH or named with `--mb`, and imports nothing outside itself apart from `vitest` in its tests.

Outside the folder, these name it. Move or delete them with it:

- `packages/cli/package.json` `files`: the line that keeps the tests out of the npm package. The CLI ships the rest as a skill because it sits in `skill-data/`.
- `vitest.workspace.ts`: the `unit` project's glob for the folder's tests.
- `packages/cli/src/core/skills.test.ts`: the skill's name and its `requires` list.
- `packages/cli/skill-data/data-app-testing/SKILL.md`: the pointer to this skill.
- `CLAUDE.md`: the rule that exempts `gate.mjs` from the `src/` layering rules, and the `unit` row of the test table.
