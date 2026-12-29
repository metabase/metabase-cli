# CLAUDE.md

Metabase CLI and the `@metabase/client` and `@metabase/data-app` packages it is built on. TypeScript ESM. citty + native `fetch` + Zod + @clack/prompts. oxlint + oxfmt. vitest. tsdown.

This file is rules only. Architecture and rationale live in `docs/architecture.md`; workflows live in the skills under `.claude/skills/`.

## Types

- No `as` casts (`as X`, `as unknown as X`, `as never`, `as any`). Use type guards or Zod `.parse` at boundaries. `as const` is fine.
- No `any`. No `Record<string, unknown>` for API responses — every cross-network value gets a named Zod schema in the client's `domain/`, parsed at the boundary. Sole exemption: `packages/cli/src/output/projection.ts`.
- No `!` non-null assertions. Restructure with a helper returning a named result-or-`null` interface, as `packages/cli/src/core/config.ts` does with `resolveUrl` / `resolveCredential`.
- No inline object types in unions, returns, or params. Name them via `interface` or `type`.
- Derive types from values (`typeof X`, mapped types over `keyof typeof X`, citty's `ParsedArgs<typeof cmd.args>`). A hand-written interface mirroring a value's shape drifts silently.
- Type guards must check the property that distinguishes what they narrow, not a weaker shared one.

## Code

- No file extensions in imports (`./foo`, not `./foo.ts`). `import type` for type-only imports.
- No comments unless the WHY is non-obvious. Never WHAT, never task/PR/path refs. This applies to prose docs too — describe the end state, never the change to it. Delete on sight: "now", "no longer", "previously", "used to", "the new …", "moved to", "renamed".
- Fail fast at boundaries. JSON parsing, file reads, HTTP responses throw or return a typed error on malformed input. Empty `catch {}` is forbidden.
- No placeholder fallbacks for absent state. `?? ""` / `?? 0` / `?? []` / `?? {}` to satisfy a type when the semantic is "missing" hides bugs — model absence with `null` or a discriminated union.
- No magic literals. Recurring constants (byte caps, timeouts, exit codes, file modes) get a named constant colocated with the canonical user.
- No boolean traps. 2+ boolean params becomes a named-options object or two functions.
- No big inline expressions. Split into semantically-named locals; flatten ternary chains with early returns or a lookup.
- Prefer the simplest realistic expression. No ceremony — repeated `override readonly`, generic gymnastics, intermediate abstract classes — where a plain field or early return is clearer.
- When a new helper subsumes an older narrower one, delete the older one in the same change.
- An `export` in `packages/cli` needs an importer outside its own file; a `*.test.ts` importer counts. The CLI ships as a bundled binary with no `exports`/`main`/`types`, so a symbol nothing imports is exported for nobody. `packages/client` and `packages/data-app` are exempt — their `exports` maps make any named module public surface.
- Never fake green. No `oxlint-disable`, no `@ts-expect-error`, no `.skip`/`.todo` on a test that used to run, no weakening an assertion to match wrong output, no silently narrowing scope. If it can't pass honestly, stop and report the blocker.

## Layout

| Path                | What                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/client`   | Publishable Metabase API client: Zod `domain/` schemas, `resources/` methods, `http/` boundary, OAuth, `version/` (server profile, feature rules, method requirements) |
| `packages/data-app` | Publishable logic for a data app's files, which the CLI runs on and other applications install                                                                         |
| `packages/cli`      | Publishable CLI: `commands/` (shell only), `core/` (pure logic), `output/` (presentation), `runtime/` (platform glue)                                                  |
| `tests/e2e`         | Built-binary tier against a live Metabase                                                                                                                              |

- Nothing in `packages/client` may import from `packages/cli`, touch `process`, or mutate process-global state. Its dependency budget is `zod` (peer) + `node:` builtins.
- Nothing in `packages/data-app` may import from `packages/cli`. Its dependency budget is `yaml`, `zod` (peer), `@metabase/client` (optional peer) + `node:` builtins. Its build leaves `@metabase/client` external, and the CLI's build inlines both packages. Its main entry, `src/index.ts`, imports no `node:` module and nothing but types from `@metabase/client`; disk code is in `src/node.ts`, which takes the repository root, and `src/entities.ts`, which takes paths. `src/generate.ts` may import the client but no `node:` module. The package starts no process: the caller passes the function that runs a command.
- Within `packages/client`, only `client.ts` and `resources/` may import from `resources/`. The CLI may `import type` from the resource subpaths the `exports` map publishes.
- `JSON.parse` only in `json.ts`. `fetch` only in `http/` (plus `packages/cli/src/core/npm-registry.ts`, which is not a Metabase endpoint). `new URL(` only in `url.ts` and `http/`. Within `packages/client`, a `setTimeout` wait loop only in `poll.ts` and `http/retry.ts`; in `packages/cli`, a hand-rolled one nowhere — wait on `node:timers/promises`.
- `process.exit` only in the CLI entry; `process.stdout.write` only in `output/`; `child_process` only in `runtime/process.ts`. `src/output/` must not import the HTTP layer — reach for `@metabase/client/errors`.
- TLS trust is the host application's to configure, so `node:tls` appears nowhere in `packages/client`; the CLI opts in for itself via `core/system-ca.ts`.
- Every `MB_` env var name is a const in `packages/cli/src/core/env.ts` and is read through `readEnv`, never raw `process.env[...]`. `MB_URL` / `MB_API_KEY` are read in `core/config.ts` only.
- Multi-instance commands use profiles (`--from-profile` / `--to-profile`) routed through the same `resolveConfig`. No `MB_SOURCE_*` family, no parallel client getter.
- The help text is the docs: `scripts/generate-docs.ts`, which the CLI build runs, writes the command reference from the command tree and the guides in `packages/cli/guides/`. A change to what a command does changes its text in the same diff. Load the `write-docs` skill before you change a `description`, `details`, `docs`, flag description, `examples` entry or guide. Never commit a copy of the generated pages.
- A directory earns subfolders at ~8–10 files **and** 2+ concern-clusters. Single-role directories (`domain/`, `commands/<noun>/`) stay flat at any size. Never create a folder for one file.
- Never add: a catch-all module or bucket directory (`api.ts`, `schemas.ts`, `lib/`, `_shared/`, `_utils/`, `common/`, `misc/`); a third-party HTTP library; a dotenv parser (use `--env-file`); a color library; a dependency for a one-off helper.

## Commands

- Use `defineMetabaseCommand({ meta, args, requires, run })` from `commands/runtime.ts`, never citty's `defineCommand`. Spread the shared flag sets from `commands/flags.ts` (`outputFlags`, `profileFlag`, `connectionFlags`, plus `listFlags` for a list command). A new global flag must also be added to `GLOBAL_FLAG_ARGS` in `commands/global-flags.ts` or it will not survive hoisting.
- Commands call the client, never the wire. An `/api/` path literal or a `requestParsed` / `requestRaw` / `requestStream` / `paginatePages` call inside `src/commands/` belongs in `resources/`. Both rules are absolute and carry no allowlist. The one sanctioned request a command issues by name is `tryDiscoverMetadata` in `auth/login.ts`, which runs before there is a transport to hang it on.
- Every command declares `requires`: the `MethodKey` list of every `client.<ns>.<method>(` its body reaches (plus the methods of any helper it hands the client to), or `null` for a command that never reaches a server. The field is required, so an omission is a compile error. `commands/requires-guard.test.ts` asserts the declaration equals the calls in the body, so a list is never guessed. `help --json` reports the features the methods need, derived from `METHOD_REQUIREMENTS`. The CLI never refuses on a cached profile: the server decides, and the client explains its refusal.
- A command's JSON body is declared through `inputSchema` (plus `embeddedDocuments` for each query the schema leaves open) or `inputDocuments`. A Zod body is read only through the `readBody` that `defineMetabaseCommand` hands the command, never `readJsonBody` directly.
- Import prompts from `output/prompt.ts`, never `@clack/prompts` directly — that is where cancel becomes `AbortError`.
- Anything that can block takes `interruptSignal` explicitly: client construction, every `WaitSchedule`, any long-running fetch.

## Schemas

Every resource lives in `packages/client/src/domain/<resource-singular>.ts` and exports exactly two things:

1. **`<Resource>`** — `z.object({...}).loose()`, type aliased via `z.infer`. Loose so API additions don't break us.
2. **`<Resource>Compact`** — `<Resource>.pick({...}).strip()`. The trailing `.strip()` is mandatory: Zod 4's `.pick()` inherits a `.loose()` parent's catchall and silently passes every field through without it.

- Trim to what an agent needs: ids, names, FK targets, base/semantic types, descriptions. Drop sync flags, fingerprints, timestamps, internal plumbing.
- Pin closed enums with `z.enum([...])` where the backend enumerates the values, so a new server value fails loudly instead of passing as an untyped string.
- `.optional()` on a domain field means every supported server may omit it. Absence or a different shape on some majors is never an optional: it is a module-private `<Resource>WireV<N>` schema for that generation plus a converter to the canonical shape, selected by a feature and handed to the transport as a reader (`<resource><Endpoint>Schema(features): z.ZodType<Resource>`), and the canonical field is `nullable`, where `null` means "this server cannot say". Where an older generation's releases differ within a major, which no feature tells apart, and a field one release leaves out would read as a real `null` from another, no converter can keep their states apart: such a method is refused before the request on a server without its feature, through `refuse`, as `dataTest.listWithLastRun` is.
- Canonical is the newest supported server's shape. A converter may add fields but never collapses two distinguishable wire states into one canonical state, and it strips the wire fields it owns so the canonical JSON is identical on every server.
- Only `version/features.ts` compares a Metabase major (`major-comparison-guard.test.ts` enforces it; `profile.ts` and `tag.ts` place and parse). Everything else branches on a named feature from `FEATURE_RULES`. A feature name describes a behaviour (`transformTargetTableId`), never a version, and every version-gated rule must be non-constant across `KNOWN_RANGE.min … max + 1` (`features.test.ts`), so a rule that stops flipping is deleted with its wire variant and converter.
- Every resource method declares its features in `version/requirements.ts` (strictest first); `requirements.test.ts` asserts the table names exactly the methods the client exposes. The server decides what it allows, so nothing refuses on the table's word: a resource exports each gated method through exactly one of `explain("<method>", fn, parameters?)`, `explainWalk(…)` for a method answering an async iterable, `refuse("<method>", fn)` for a method refused before the wire (below), or `refuseAfterReading("<method>", reader, fn)` for one refused by the session-properties read it answers from, from `const { explain, explainWalk, refuse, refuseAfterReading } = explainer(transport, "<ns>")` (`version/refusal.ts`), which type-checks each name against its namespace; `explain-guard.test.ts` fails a gated method not wrapped exactly once. When the server rejects an explained call, `explainRefusal` reads a profile the client probed itself, or one the caller handed in as `trustedServer`, and turns the rejection into a `CapabilityError` that carries the server's own answer. A parameter an older server rejects is named through `parameters`, a small named function beside the method returning `{ feature, fields }` entries: the feature and the request fields the argument travels in; a 400 naming a field outside those is the server's own error, not the feature's refusal. Only a call an unsupporting server would answer wrongly without a word — a parameter it drops or rewrites, or a method whose answer it would read differently — or a method no converter can read (above) is refused before the wire, never against the cached profile: a whole method through `refuse`, which runs its `METHOD_REQUIREMENTS` entry through `transport.requireFeatures` and so must end in optional `RequestOptions`, or, when it answers from a setting the session properties carry, through `refuseAfterReading`, which reads them afresh through `transport.probe`, judges the same entry against the profile that read settled, and hands them, with the call's options, to the method, so the refusal costs no request of its own; a parameter through `transport.requireFeatures` (or a value check on `transport.preflightServer()`) inside the method. Every such refusal is thrown through `transport.refuseBeforeSending`, never directly, and a value check reads its profile through `preflightServer`, because the caller may skip these checks (`onPreflightSkipped`) and the transport alone decides that. Say in a comment what the server does with it. Where an older server ignores a key a newer one requires, send it on every server rather than choosing by feature; where an older server acts on it instead (a git-sync export's `branch` switches the tracked branch), send it only where the feature holds. A method that reads a version-selected shape then reads `(await transport.server()).features` and parses with the reader.
- Presentation is the CLI's: the terminal binding is `<resource>View` in `packages/cli/src/output/views/<r>.ts`. Never inline a column list in a command; never put a `ColumnDef` on the client surface.
- Resource methods (`packages/client/src/resources/<r>.ts`) are the only layer naming an `/api/` path. Path params positional, then params, then options; params use Metabase's own field names verbatim with no mapping layer; transport concerns (`signal`, `timeoutMs`, `retries`) only in the trailing options; wire envelopes stay module-private; methods return domain values, and a non-paginated list returns `ListResult<T>`; every string path param goes through `encodeURIComponent`; every method carries the endpoint's description as a doc comment.
- List commands wrap items in `ListEnvelope<T>` via one of `windowList` / `windowServerPage` / `collectForOutput` (`packages/cli/src/output/window.ts`), and export the envelope schema as a named const used both as the command's `outputSchema` and by its e2e test. `has_more` reports what the walk observed — only a source that ran dry may report `false`, and a server count never overrides rows already in hand. `has_more: true` carries a `next_offset` greater than `offset`, or `null` when `--max-bytes` left no room for a single row — an empty window has nowhere to resume from, so it reports the rows that remain and offers no offset to repeat.
- The client is embeddable: no message it produces may name the CLI, an `mb` command, or a CLI flag.

## Skills

- A shipped skill under `packages/cli/skill-data/` describes the newest Metabase plainly, with no version prose. What it relies on is declared: `requires: [<FeatureName>, …]` in frontmatter for the whole skill, and `<!-- requires: a, b -->` … `<!-- /requires -->` around a passage, each marker on its own line and never inside a Markdown table. `core/skills.ts` validates both on every read; `core/skills.test.ts` pins the shipped skill-level map, so a new feature-bound skill is added there.

## Tests

- Test code is code: the type rules above apply in full.
- Tests import production schemas from source and never redeclare them, and reuse the client's helpers (`parseJson`, `pollUntil`, `isFileNotFoundError`, `errorMessage`) rather than reimplementing them.
- Assertions are full and exact: `toEqual(<full object>)` over field-by-field `toBe`; exact exit codes (`toBe(2)`, never `.not.toBe(0)`); exact error strings (`toContain("…")` / `toBe("…")`, never `toMatch(/…/i)`). When asserting an error, assert the type AND the exact message slice.
- One concept per test. No tautologies, no tests that re-encode the implementation, no fixture values used by zero assertions. Never `expect(Schema.parse(fixture)).toEqual(fixture)` — schema correctness is proven in e2e against live output.
- `vi.mock` is a last resort. Acceptable only to isolate a side-effecting dep that pollutes the host (e.g. the OS keyring) or to inject a fixture into a fully-exercised pipeline. Never to make a one-line wrapper "testable in isolation".
- Layering rules apply to production source only; `*.test.ts` may import across layers.

| Tier   | Glob                                                                   | Network       | When                |
| ------ | ---------------------------------------------------------------------- | ------------- | ------------------- |
| `unit` | `packages/*/src/**/*.test.ts`, `packages/cli/skill-data/**/*.test.mjs` | none          | every source change |
| `e2e`  | `tests/e2e/**/*.e2e.test.ts`                                           | live Metabase | every new command   |

E2E invariants — the full contract is in `.claude/skills/add-e2e-test`:

- `runCli` is the only way to invoke the CLI. Never call `execa` / `child_process`, never `fetch` Metabase directly.
- Never hard-code an entity id or an API key. Read ids from `SEEDED`, credentials via `readBootstrap()`.
- State does not persist between tests — each opens on the restored snapshot. Capturing a snapshot is the bootstrap's alone.
- A gated suite passes a `lane` label to `requireServer(lane, {...})` / `requireOAuthServer(lane)`, or `requireServerWithout(lane, {...})` for a lane pinning how a server lacking a feature answers, so a skipped lane is reported rather than counted as passing.
- Never read or print the EE license token (`MB_PREMIUM_EMBEDDING_TOKEN`). To check whether a token-gated lane runs, test the env var for `undefined` — never its value.

## Releases

- A merge to `main` publishes a package only when the `version` in its `package.json` is not on npm yet, so a change that a package's users must get raises that `version`. A build that inlines another package ships its own copy of it: a change in `packages/client` or `packages/data-app` reaches `mb` users only with a higher version of `packages/cli`, and one in `packages/client` reaches `mb-env` users only with a higher version of `packages/env`.

## Gate

`bun install` (npm is too old). The whole gate is `bun run check` — `tsc --noEmit`, `oxlint`, `oxfmt --check`, `bun run test`, `lint:skills`, in that order, stopping at the first failure. `bun run check:fix` applies the fixing variants.

Nothing is done until `bun run check` passes. A change touching a command's behaviour isn't done until its e2e lane passes too (`bun run build && bun run e2e:up && bun run e2e:bootstrap`, then `bun run test:e2e`).

Never name the gate after an npm lifecycle hook (`prepare`, `postinstall`) — bun runs those during `bun install`.
