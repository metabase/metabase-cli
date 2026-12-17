---
name: core
description: Foundations for driving Metabase from the terminal with the `mb` CLI — authentication and named profiles, the flag/output/`--json` conventions every command shares, JSON body input, and command discovery via `--help` and `mb schema`, where each command's own rules are (db, table, field, upload, content translation, card, dashboard, collection, segment, measure, timeline, alert, subscription, library, setting, search, eid). Load first for any `mb` task; it routes to the specialized skills for deeper work.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
---

# metabase-cli (core)

The official Metabase CLI (`mb`) drives a Metabase instance over its REST API.

Commands by task:

```
Connect and set up: auth setup upgrade doctor complete
Explore and query: search open query dependency
Data model: db table field upload library segment measure glossary
Content: card dashboard document collection snippet timeline timeline-event
Delivery and apps: alert subscription data-app data-action http-action http-service
Transforms: transform transform-job transform-tag transform-index test test-fixture test-suite
Version control and checks: git-sync worktree workspace ci lint serialization
Administration: group api-key setting content-translation
Skills and utilities: skills schema eid uuid nano-id
```

The conventions below — auth, flags, output, body input — hold on each command that takes them. A few flows have their own skills (see "Specialized skills"). When a card needs a query, prefer MBQL over SQL (portable, pre-flight-validated; load `mbql`); fall back to SQL when MBQL can't express it.

## Auth & profiles

**The agent does not log in for the user.** The human picks the URL, pastes credentials, and stores a named profile. The agent picks a profile by the rules below and passes `--profile <name>` through every command.

```bash
mb auth list --json                      # → list envelope; data is [{profile,url,authenticated,status,…}]
mb auth status --json                    # → {profile, present, url} for the profile in use
mb auth status --profile <name> --json   # health probe for one profile
```

`auth list` probes every profile in one call; `status` is `ok` / `auth-failed` / `network-error` / `server-error` / `not-probed`. Use it before asking which profile to pick.

- `printenv MB_PROFILE` prints a name → use that profile without asking, unless the user names another.
- One profile and intent doesn't disambiguate → use it.
- Several → ask the user which one with your agent's question tool, presenting the names from `auth list`.
- Empty `data: []` → ask the user to run `mb auth login` themselves and tell you the profile name.

Profile names are local labels (`prod`, `staging`).

Credentials for scripts and agents, best first: 1. a profile; 2. `MB_API_KEY`; 3. a piped key, `printf %s "$KEY" | mb … --api-key -` (a body then needs `--body`/`--file`). `--api-key <value>` shows in `ps` and shell history.

A profile may be limited on purpose, so a permission refusal is an answer to report, not an error to fix: tell the user which command failed, and never get around it by switching profile, asking for an admin key, or changing ids. A refusal has the `code` `auth.forbidden`. A dashboard pre-flight's `card <id> is not readable: …` (stdout, exit 2) is a refusal too, though its `code` is `usage.invalid-value`.

## Flag conventions

**`--profile` goes before or after the verb chain, never inside it.**

```bash
✅ mb table list --profile prod --json
✅ mb --profile prod table list
❌ mb table --profile prod list  # → --profile goes before or after the command, never inside it
```

**`--wait` for async operations.** `transform run`, `git-sync import`, and similar verbs return immediately; pass `--wait` whenever the next step depends on completion, or you race the operation.

**Some "lookup" verbs return JSON envelopes, not bare values.** `mb setting get <key>` returns `{"key": "...", "value": ...}`. Extract before reusing:

```bash
VALUE=$(mb setting get <key> --json | jq -r '.value')
```

## Output

Every list/get verb supports the same output flags:

- `--json` — emit the full JSON envelope, safe for `jq`. Default is text at a terminal, JSON when piped.
- `--full` — include every field (the compact projection is the default, and is the agent-facing contract).
- `--fields a,b.c.d` — project specific dot-paths. Mutually exclusive with `--full`. **Paths are relative to each `data[]` item on list verbs, and to the root on single-item verbs.** So `--fields id,name` on `… list` / `database schema-tables` (`data.id` and `data[].id` fail with `unknown field path: "data.id"`), `--fields id,name,display` on `card get`, and `--fields data.rows` on `mb query` (whose `data` is an object).
- `--max-bytes <n>` — cap output size (default 24576; `0` disables). A list drops trailing items and sets `truncated` (below). A single-item read never truncates: over the cap it exits 2 naming the remedy, on schema-shaped commands the narrower command to run instead of raising the cap. A write has already landed, so over the cap it exits 0 with `truncated.omitted` naming the fields left out (a `--fields` path it lacks falls back to the default fields): read the rest back with `get`, never resend the write.
- JSON output is a single line when stdout is piped (pretty-printed only at a TTY) — always parse it, never scrape by line position.
- A JSON-mode failure goes to stderr, one line when stderr is piped (pretty-printed at a TTY), `{ok:false,error:{category,code,message,remedies,exitCode}}`: **branch on `code`, never `message`**: `usage.*` fix the call, `auth.not-logged-in` have the user log in, `server.*` stop, only `network.unreachable`, `http.server-error`, `http.rate-limited` and `timeout` may pass on a retry of a read (after a write, check it applied first: a timed-out `--wait` already started its run), and `auth.profile-refreshed` on one retry; `remedies` lists the next steps.

## List windows and resumption

Every list verb takes `--limit <n>` (items this call returns) and `--offset <n>` (where the window starts, default `0`), and answers with one envelope, metadata first so the counts and the resumption point survive a cut tail: `{returned, offset, limit?, total, has_more, next_offset, truncated?, data}`. `truncated` is `{reason: "max_bytes", bytes: N}`.

- **`has_more` decides whether to keep going — never compare counts.** `total` is the server's count where it reports one and `null` elsewhere, so arithmetic over it is no termination condition.
- **To continue, pass `next_offset` back as `--offset`.** When `has_more` is false, `next_offset` is `null`.
- **`truncated` means the byte cap cut the output, not that the data ran out.** `has_more`/`next_offset` are recomputed to the cut point, so a capped list resumes like any window. Its `bytes` is what the untruncated answer would have measured. Narrow rows with `--fields` rather than raising `--max-bytes`: the cap counts only the fields you ask for. When not even one row fits, `data` is empty, `has_more` is `true` and `next_offset` is `null`: narrow with `--fields` or raise `--max-bytes`.
- `limit` is echoed only when you passed `--limit` — except `mb search`, which defaults to `--limit 20` and so always reports one. On nouns the server doesn't page, one large `--limit` with narrow `--fields` is a single request; many small `--offset` hops are one request each.

The whole walk, literally:

```bash
offset=0
while : ; do
  out=$(mb table list --db-id 1 --limit 50 --offset "$offset" --fields id,name --profile <n> --json)
  echo "$out" | jq -c '.data[]'
  [ "$(echo "$out" | jq -r '.has_more')" = "true" ] || break
  offset=$(echo "$out" | jq -r '.next_offset')
done
```

## Body input (create / update / run)

Verbs that take a payload accept it from one of four sources, **first non-empty wins**:

1. `--body '<inline JSON>'`
2. `--file <path>` — JSON file
3. stdin (auto-detected when piped; `--file -` names it explicitly)
4. positional argument

Exactly one; more than one of `--body` / `--file` / a positional argument is a `ConfigError`.

```bash
cat > ./.scratch/body.json <<'EOF'
{ ... }
EOF
mb <noun> create --file ./.scratch/body.json --profile <n> --json
```

Single-quoted `'EOF'` stops the shell interpolating `$vars` inside the JSON.

Write working files to **`./.scratch`** (`mkdir -p ./.scratch` first), never `/tmp`: better permissions, kept for the session, reviewable by the user.

On an update, a list field usually replaces the whole stored list, and what you leave out is deleted: read the current list in full first, and check in the command's `--help` how.

After a create or edit, give the user the link from `mb open <type> <id> --no-browser`.

<!-- requires: remoteSync -->

Content in a remote-synced collection may depend only on synced content: depending on the server, a write that breaks this is refused, or the export fails, naming the content outside sync scope. Build versioned content inside the synced collection; to move existing content in, see `git-sync`.

<!-- /requires -->

## Discovering commands and schemas

**Before you use a command for the first time, read `mb <noun> --help` and then `mb <noun> <verb> --help`.** The command's own rules are there and not in this skill: required body fields, what an update replaces, refusals, limits. The noun's page holds what all its verbs share and lists them; the verb's page holds the rest.

Cheapest source that answers the question wins:

- What nouns/verbs exist? → `mb --help`, then `mb <noun> --help`. Add `--json` for a `{command, description}` index (root: every command).
- What flags does a command take? → `mb <command> --help` — its rules, flags with enums and defaults, examples.
- Body shape before authoring, output before parsing? → `mb schema <command>`: the body's JSON Schema, a feature a field needs in its `description`; `--output` for output.
- Flags, arg types, needed features? → `mb <command> --help --json`.

```bash
mb card query --help          # flags, enums, defaults, examples
mb schema card create         # body schema before authoring
mb schema card list --output  # output schema before parsing
mb transform --help --json | jq -r '.commands[].command'  # verbs under "transform"
```

## Specialized skills (load on demand)

This file and the command's `--help` are enough for any single-command task. For anything deeper, load the relevant skill (`mb skills get <name>`) **proactively**.

- **`mbql`** — authoring/fixing any MBQL query body (`mb query`, card `dataset_query`, transform `source.query`, measure/segment `definition`); reading `--dry-run` errors.
- **`native-sql`** — authoring a native SQL `dataset_query` with parameters: template tags, field filters vs. raw variables, snippets, card references, and wiring a tag to a dashboard filter. The SQL fallback when MBQL can't express it (`mbql` first).
- **`visualization`** — choosing a card's `display` and authoring `visualization_settings`. The presentation counterpart to `mbql`.
- **`dashboard`** — laying out dashcards on the 24-column grid and building interactive dashboards: wiring filters (parameters + mappings), linked/cascading filters, cross-filtering, click behavior, series, and tabs. Load before you compose `dashcards` or `parameters`.
- **`metadata`** — setting field/table metadata: semantic types, foreign-key targets, dropdown/scan behavior, and column visibility, and the downstream features each unlocks. Load when editing what a column _means_, not its data.
- **`notification`** — scheduled delivery: question alerts (`mb alert`) and dashboard subscriptions (`mb subscription`). Choosing between them, the two schedule/recipient contracts, channel prerequisites, testing a send.
<!-- requires: transforms -->
- **`transform`** — transform body JSON, create + run-with-wait, run inspection, tags, jobs.
  <!-- /requires -->
  <!-- requires: transformTests -->
- **`data-test`** — any entity's tests (`mb test`).
<!-- /requires -->
- **`document`** — Metabase documents (TipTap body, embedding cards).
<!-- requires: dataActionsWithoutModel -->
- **`data-action`** — writes, as table actions or SQL query actions: enabling, body, parameters, running.
  <!-- /requires -->
  <!-- requires: remoteSync -->
- **`git-sync`** — round-tripping content to/from a git remote.
  <!-- /requires -->
  <!-- requires: serializationLint -->
- **`serialization`** — lint and normalize serialized YAML.
  <!-- /requires -->
  <!-- requires: dataApps -->
- **`data-app`** — data apps: create, preview, publish (start here).
  <!-- /requires -->
  <!-- requires: dataAppHttpActions -->
- **`http-action`** — HTTP actions to outside services.
  <!-- /requires -->
  <!-- requires: dataApps, transforms, library, remoteSync -->
- **`data-app-migration`** — move an app's own analytics (any stack) into a Metabase data app: probe the code, ask what it can't answer, build the data side, have the data-app skills build the app, prove parity.
<!-- /requires -->
- **`data-workflow`** — the guided, end-to-end data workflow: investigate raw data, build clean analysis-ready tables, define reusable segments/measures/metrics, answer questions, build dashboards. **Start here when the user states a goal rather than a single verb** — "make sense of my data", "build a data model", "be my data analyst".

If a task spans more than one, load each. `mb skills list` enumerates the skills the server can use, and `mb skills get` prints a skill with the sections that server cannot use left out; `--unfiltered` shows everything.

## Don't

- Don't paste credentials or warehouse passwords in chat. Have the user run the storing command.
- Don't shell into `curl` against `/api/...` (or add an HTTP library) when a `mb <verb>` exists — that bypasses retries, schema validation, and credential redaction.
