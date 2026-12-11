---
name: core
description: Foundations for driving Metabase from the terminal with the `mb` CLI — authentication and named profiles, the flag/output/`--json` conventions every command shares, JSON body input, command discovery via `--help` and `mb schema`, and the per-resource footguns (db, table, field, upload, content translation, card, dashboard, collection, segment, measure, timeline, alert, subscription, library, setting, search, eid). Load first for any `mb` task; it routes to the specialized skills for deeper work.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
---

# metabase-cli (core)

The official Metabase CLI (`mb`) drives a Metabase instance over its REST API.

Commands by task:

```
Connect and set up: auth setup upgrade
Explore and query: search open query dependency
Data model: db table field upload library segment measure glossary
Content: card dashboard document collection snippet timeline timeline-event
Delivery and apps: alert subscription data-app data-action
Transforms: transform transform-job transform-tag transform-index test test-suite
Version control and checks: git-sync worktree workspace ci lint
Administration: group api-key setting content-translation
Skills and utilities: skills schema eid uuid nano-id
```

The conventions below — auth, flags, output, body input — hold on each command that takes them. A few flows have their own skills (see "Specialized skills"). When a card needs a query, prefer MBQL over SQL (portable, pre-flight-validated — load `mbql`); fall back to SQL when MBQL can't express it.

## Auth & profiles

**The agent does not log in for the user.** Authentication is the human's job: they pick the URL, paste credentials, and store a named profile. The agent picks a profile by the rules below and passes `--profile <name>` through every command.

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

Profile names are arbitrary local labels (`prod`, `staging`).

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
- A JSON-mode failure goes to stderr, one line when stderr is piped (pretty-printed at a TTY), `{"ok":false,"error":{"category","code","message","remedies","exitCode"}}`: **branch on `code`, never `message`**: `usage.*` fix the call, `auth.not-logged-in` have the user log in, `server.*` stop, only `network.unreachable`, `http.server-error`, `http.rate-limited` and `timeout` may pass on a retry of a read (after a write, check it applied first: a timed-out `--wait` already started its run), and `auth.profile-refreshed` on one retry; `remedies` lists the next steps.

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

Write working files to **`./.scratch`** in the current directory (`mkdir -p ./.scratch` first), never `/tmp`: better permissions, kept for the session, reviewable by the user.

## Discovering commands and schemas

Cheapest source that answers the question wins:

- What nouns/verbs exist? → `mb --help`, then `mb <noun> --help`. Add `--json` for a `{command, description}` index (root: every command).
- What flags does a command take? → `mb <command> --help` — flags with enums and defaults, examples, ~1 KB.
- Body shape before authoring, output before parsing? → `mb schema <command>`: the body's JSON Schema, a feature a field needs in its `description`; `--output` for output.
- Flags, arg types, needed features? → `mb <command> --help --json`.

```bash
mb card query --help          # flags, enums, defaults, examples
mb schema card create         # body schema before authoring
mb schema card list --output  # output schema before parsing
mb transform --help --json | jq -r '.commands[].command'  # verbs under "transform"
```

## Resource quirks worth memorizing

What `--help` doesn't say: footguns and non-obvious behaviors.

- **db traversal: the hydration ladder.** Start with `database get <db-id> --include tables`, the compact table map (id, name, schema, description), one call for most databases; then `table fields <table-id>` per relevant table. `--include tables.fields` is the full rollup, for small databases only. Hundreds of tables? Traverse by schema (`database schemas <db-id>` → `database schema-tables <db-id> <schema>`) or find tables by name (`search <term> --models table --db-id <db-id> --limit 10`). `db sync-schema` / `rescan-values` queue async work and return `{status:"ok"}` at once; `sync-schema --wait` blocks until `initial_sync_status: complete`.
- **table fields.** `table get` never returns fields on its own — pass `--include fields` (compact; `--full` adds FK targets and dimensions) or use `table fields <id>` (list envelope). `table update` patches table-level metadata only; physical columns aren't editable.
- **field has no `list`.** Fields are per-table: `table get <id> --include fields`. Never enumerate fields across a whole db (context blow-up). `field summary` is live cardinality `{field_id, count, distincts}`; `field values` is the cached distinct set (`has_more_values: true` ⇒ truncated cache). `field update` patches metadata only (`base_type` isn't editable) — this is where you set a column's `semantic_type` or foreign-key target.
- **upload (CSV → tables).** `upload csv --file <path>` creates a new table + model (prints `{model_id, table_id}`); `upload append <table-id>` / `upload replace <table-id> --file <path>` add to / overwrite a table **previously created by upload** (columns must match). The destination db+schema is admin-configured, not per-call: `mb setting get uploads-settings --json` (admin only; `db_id: null` ⇒ uploads off). `--collection <id|root>` only sets the model's collection. Max 50 MB. Errors: **"The uploads database is not configured."** = no db has uploads enabled; **"Uploads are not enabled."** = the append/replace target isn't an uploaded table.
<!-- requires: contentTranslation -->
- **content-translation.** Admin-only, and separate from Remote Sync. `content-translation download > translations.csv` streams the complete active dictionary; `content-translation upload --file translations.csv` replaces every active translation with the file's contents. Always upload the canonical complete CSV, never a partial patch. An empty dictionary downloads as Metabase's four-row sample dictionary — don't re-upload it as real translations. Metabase limits dictionaries to 1.5 MiB.
<!-- /requires -->
- **card.** `dataset_query` is the `mbql/query` object itself (→ `mbql`). `--export-format csv|xlsx` streams the raw export (pipe to a file), bypassing the JSON envelope. `archive` is the only delete; unarchive with `update --body '{"archived":false}'`. `visualization_settings` keys are scoped by `display` and aren't pre-flighted — see `visualization`.
- **dashboard.** Dashcards round-trip through `PUT /api/dashboard/:id` (no per-dashcard endpoint): `update-dashcard <dash-id> <dashcard-id>` patches one safely; `update --body '{"dashcards":[…]}'` replaces the set (omitted ids are deleted; negative ids are new cards). Every dashcard, existing ones included, needs `card_id`; a non-question card is `card_id:null` plus `visualization_settings.virtual_card` (`{display:"text"|"heading"|"link"|…}`). `create` takes the **same** array, so lay out the whole dashboard in one call. `create`/`update` pre-flight every positive `card_id` and exit **2** with `{ok:false,errors:[…]}` on a bad ref (non-bypassable). `dashboard get <id>` (or `--full`) hydrates dashcards/tabs; `list` omits them. **The grid is 24 columns:** `{col, row, size_x, size_y}` are grid units, **full-width is `size_x: 24`**; keep `col + size_x ≤ 24`, start a full-width stack at `col` 0, and don't overlap (the server stores collisions as sent). Load the `dashboard` skill (layout patterns, per-chart default sizes) before composing `dashcards`.
- **dashboard parameters (filters).** The `parameters` array holds a dashboard's filter widgets; read it with `dashboard get <id> --fields parameters --json` (no separate verb). **Editing replaces the _whole_ array** (like dashcards): read-modify-write, and omitting a parameter deletes it. A parameter filters a card only once **mapped** in that dashcard's `parameter_mappings`; unmapped, it is an inert widget. `type` is a **closed enum**; an unlisted value is a parse error that echoes the allowed set. `dashboard parameter-values <id> <parameter-id> [--query <substr>]` fetches a widget's selectable values (`{values, has_more_values}`; `--query` is a case-insensitive substring search). Load the `dashboard` skill (types, ids, mapping targets, value sources) before authoring `parameters`.
<!-- requires: contentVerification -->
- **verify.** `card verify <id>` / `dashboard verify <id>` (admins only) mark it verified (rank boost, `search --verified`). `--remove` (or a card query edit) withdraws it; `--text` adds a note; `get <id> --fields moderation_reviews` reads it. Verify only what you checked and the user approved.
<!-- /requires -->
- **alert / subscription are two unrelated systems.** `alert` watches one **card** and fires on a send condition (`/api/notification`: a cron string, `channel/email`-prefixed handlers, typed recipients); `subscription` delivers one **dashboard** on a schedule (`/api/pulse`: structured `schedule_type` + hour/day/frame, bare `email` channels, `{id}|{email}` recipients). The bodies are not interchangeable. Both silently deliver nowhere without SMTP or a Slack app: check `mb setting get 'email-configured?'` (quote it; `?` is a shell glob) first. Their list fields (`handlers`/`subscriptions`, `channels`/`cards`) **replace wholesale** on update, so adding a recipient is a read-modify-write. `mb card alerts <id>` and `mb dashboard subscriptions <id>` list what is attached; `archive` deactivates rather than deletes. Load the `notification` skill before authoring either body.
- **snippet `--archived` is a swap, not a union** — list returns _either_ active _or_ archived rows, never both. (Same for `--filter archived` on dashboard/collection.)
- **segment / measure.** `update` and `archive` require a non-blank `revision_message` (audit-logged); the CLI does not synthesize it on `update`. `archive` defaults to `"Archived via mb CLI"` — override with `--revision-message`. `definition` is a flat MBQL clause (→ `mbql`): segment = a filter, measure = exactly one aggregation.
- **timeline / timeline-event.** A timeline's events draw only on time-series questions saved in the **same collection** (`collection_id`; null = root) — not sub-collections, never on dashboard cards — and only when the event's `timestamp` falls inside the chart's range. Event `create` requires `timestamp` (ISO 8601), `timezone` (IANA name), `time_matters` (false = date-only), and `timeline_id`; no default timeline is created. There is no `timeline-event list`; use `timeline events <id>` (`--archived` to include archived). Archiving a timeline cascades to its events; `delete` is a **hard** delete of both — prefer `archive`.
- **collection `<ref>`** (`get`/`items`): positive int, `root`, `trash`, or a 21-char entity_id; `update`/`archive` take the int only. `collection items` pages the server, pulling only what the cap can show. `collection tree` is **JSON-only** and hides the Library without `--include-library`. A transform collection needs `collection create --namespace transforms`. `update` keeps `archived` unless `--archived` is given.
<!-- requires: remoteSync -->
- **remote-synced collections.** Synced content may depend only on synced content: depending on the server, a write that breaks this is refused, or the export fails, naming the content outside sync scope. Build versioned content inside the synced collection; to move existing content in, see `git-sync`.
<!-- /requires -->
- **setting set** parses the value as **strict JSON**: a string is `'"value"'` (inner quotes), booleans `true`/`false`, numbers bare. Wrong quoting silently errors — confirm with `setting get <key>` after. `setting get --json` works on every value type (wrapping bare-text responses into `{key, value}`).
- **search vs. list.** Enumerate with `… list` verbs; `search` ranks a query or spans resources. `--search-native-query` matches native query text and keeps only query-bearing models; dashboard questions need `--include-dashboard-questions`.
<!-- requires: transforms -->
- **transform.** Iterate with `transform update <id>`, never `delete` + `create` (keeps the row, `entity_id`, materialized table, and YAML filename — avoids `_2` suffixes and noisy git history). `transform run` needs `--wait` (or `--sync`, which also waits for the output table to register and returns `target_table_id`) or you get only `{run_id, final:null}`. (→ `transform`.)
<!-- /requires -->
- **setup is one-shot.** `mb setup` walks `/api/setup` for a **fresh** instance only and errors on a configured one; mostly for bootstrapping local / e2e instances.
- **eid** translates a string entity id → numeric id: `mb eid --model <model> <eid1,eid2> --json`. Entity ids are NanoIDs that can start with `-`, which the positional form misreads as a flag (shell quotes don't help) — for those, use `--body '{"entity_ids":{"card":["-…"]}}'` (a JSON string is immune to flag parsing).
<!-- requires: library -->
- **library.** The Library is a curated subtree (`library-data` "Data" + `library-metrics` "Metrics" under a `library` root): tables in **Data** lead data pickers and rank up in search; metrics in **Metrics** lead nav, search, and the query builder. `library get` shows its Data/Metrics collection ids; `library create` provisions it (idempotent). `library publish --table-ids/--db-ids/--schemas` publishes tables into Data, **resolving the Data collection and creating the Library if absent**; each `--schemas` entry is `<db-id>:<schema>` (`1:public`), not a bare name. `publish` cascades to upstream FK dependencies, `unpublish` to downstream dependents; both need **admin or data-analyst** (Curate alone won't publish) and exit **403** without write **and** query permission on every affected table.
<!-- /requires -->
- **query / uuid.** `mb query` runs MBQL (`--dry-run` → run; `mbql`). `mb uuid --count <n>` mints an aggregation's `lib/uuid` (`mbql`) and document node `_id`s (`document`).
- **open.** After a create or edit, run `mb open <type> <id> --no-browser` and give the user the link.
<!-- requires: library, remoteSyncFlagsAnyCollection -->
- **library in git-sync.** `mb git-sync add-collection <library-id>` (the root) makes exports carry published tables' metadata (see `git-sync`).
<!-- /requires -->
- **lint.** `mb lint --help`.
<!-- requires: library, tableListPublishedFilter -->
- `table list --published-only` lists only published tables.
<!-- /requires -->

## Specialized skills (load on demand)

This file is enough for any single-command task. For anything deeper, load the relevant skill (`mb skills get <name>`) **proactively** — don't wing it from this overview.

- **`mbql`** — authoring/fixing any MBQL query body (`mb query`, card `dataset_query`, transform `source.query`, measure/segment `definition`); reading `--dry-run` errors.
- **`native-sql`** — authoring a native SQL `dataset_query` with parameters: template tags, field filters vs. raw variables, snippets, card references, and wiring a tag to a dashboard filter. The SQL fallback when MBQL can't express it (`mbql` first).
- **`visualization`** — choosing a card's `display` and authoring `visualization_settings`. The presentation counterpart to `mbql`.
- **`dashboard`** — building interactive dashboards: wiring filters (parameters + mappings), linked/cascading filters, cross-filtering, click behavior, series, and tabs. Load beyond a plain card-layout task.
- **`metadata`** — setting field/table metadata: semantic types, foreign-key targets, dropdown/scan behavior, and column visibility, and the downstream features each unlocks. Load when editing what a column _means_, not its data.
- **`notification`** — scheduled delivery: question alerts (`mb alert`) and dashboard subscriptions (`mb subscription`). Choosing between them, the two schedule/recipient contracts, channel prerequisites, testing a send.
<!-- requires: transforms -->
- **`transform`** — transform body JSON, create + run-with-wait, run inspection, tags, jobs.
  <!-- /requires -->
  <!-- requires: transformTests -->
- **`data-test`** — any entity's tests (`mb test`). **`data-test-plan`** — planning them.
<!-- /requires -->
- **`document`** — Metabase documents (TipTap body, embedding cards).
<!-- requires: dataActionsWithoutModel -->
- **`data-action`** — writes, as table actions or SQL query actions: enabling, body, parameters, running.
  <!-- /requires -->
  <!-- requires: remoteSync -->
- **`git-sync`** — round-tripping content to/from a git remote.
  <!-- /requires -->
  <!-- requires: dataApps -->
- **`data-app`** — data apps: create, preview, publish (start here).
  <!-- /requires -->
  <!-- requires: dataApps, transforms, library, remoteSync -->
- **`data-app-migration`** — move an app's own analytics (any stack) into a Metabase data app: probe the code, ask what it can't answer, build the data side, have the data-app skills build the app, prove parity.
<!-- /requires -->
- **`data-workflow`** — the guided, end-to-end data workflow: investigate raw data, build clean analysis-ready tables, define reusable segments/measures/metrics, answer questions, build dashboards. **Start here when the user states a goal rather than a single verb** — "make sense of my data", "build a data model", "be my data analyst".

If a task spans more than one, load each. `mb skills list` enumerates the skills the server can use, and `mb skills get` prints a skill with the sections that server cannot use left out; `--unfiltered` shows everything.

## Don't

- Don't paste credentials or warehouse passwords in chat. Have the user run the storing command.
- Don't shell into `curl` against `/api/...` (or add an HTTP library) when a `mb <verb>` exists — that bypasses retries, schema validation, and credential redaction.
