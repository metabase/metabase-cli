---
name: git-sync
description: Round-trip Metabase content (cards, dashboards, transforms, snippets, collections, Library-published table/field metadata) between an instance and a git remote via `mb git-sync …` — status, dirty / has-remote-changes checks, import, export (with branch guard and a preflight preview), branches, stash, add/remove a collection from sync. Load when the user wants to "import the latest changes", "export to git", "push my changes to the repo", "open a PR with my Metabase changes", "git sync", "dirty check", "stash before pulling", "add a collection to sync", or anything `mb git-sync …`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [remoteSync]
---

# git-sync (representations ↔ instance)

Metabase content (cards, dashboards, transforms, snippets, collections, …) can live in a git repo as YAML and round-trip with a Metabase instance via the `git-sync` verbs. The instance is configured by its git-sync settings (URL, branch, token, type read-only/read-write). Only flagged collections serialize, plus, unflagged: each data app's collection (with its app, `data_apps/<slug>/`, authored in the repository: `data-app`), and snippets, data actions and glossary once the Library is synced. The rest is local-only. Table and field metadata round-trips too, for Library-published tables in a flagged collection ("Published table metadata").

<!-- requires: remoteSyncTransformsSetting -->

Transforms sync while the `remote-sync-transforms` setting is on.

<!-- /requires -->

<!-- requires: remoteSyncEveryTransform -->

Every transform syncs.

<!-- /requires -->

What "push my changes" means depends on where the changes were made. Made **in the instance** (cards edited, transforms created, tables published, metadata written), "push my changes" / "save this to the repo" / "open a PR with these changes" means exporting to a branch (`export`, or a new branch: "Branches") and opening the PR from it, never reconstructing the changes as files. **Repo-first** (content YAML edited in the repo, then imported), plain `git` against the repo is the way, but only in the serialized layout already there: files in paths or formats the serializer doesn't own never apply on import.

Flag conventions and auth setup live in `core` (`mb skills get core`). Hand-authored content YAML mirrors the API form (queries per `mbql`, `visualization_settings` per `visualization`) but references by **name** (`[Sample Database, PUBLIC, ORDERS, TOTAL]`, entity-ids for cross-entity FKs) where the API uses numeric ids; model new files on the synced repo's layout.

## Precondition: read state before mutating

Always run `status` (or the individual checks below) before `import` or `export`. A plain import on a dirty instance is refused with 400; `--force` discards the local changes instead.

<!-- requires: remoteSyncMerge -->

Exporting after the remote moved on ends in a `conflict` task unless the export merges or forces.

<!-- /requires -->

```bash
mb git-sync status              --profile <n> --json   # → remote configured, sync type, branch, dirty, current task
mb git-sync is-dirty            --profile <n> --json   # → {is_dirty: bool}; instance has unexported changes
mb git-sync dirty               --profile <n> --json   # → list the dirty objects
mb git-sync current-task        --profile <n> --json   # → in-flight task (or idle)
```

<!-- requires: remoteSyncRemoteChanges -->

```bash
mb git-sync has-remote-changes  --profile <n> --json   # → {has_changes: bool, remote_version, local_version, cached}; unimported remote commits
```

<!-- /requires -->

**Clean up before exporting.** Delete the entities you don't mean to keep (a failed transform you'll retry, a test card, a draft dashboard) _before_ the first `git-sync export`: once committed, the cleanup needs a second commit and the entity stays in `git log`. For transforms, prefer `transform update <id>` over delete + create (`transform` skill).

**One Metabase version per repo.** Instances on different versions rewrite each other's files: upgrade them together.

<!-- requires: remoteSyncDirtyFromExport -->

**Format-only changes.** An entity is dirty while its export differs, byte for byte, from its file at the last sync, so a file Metabase didn't write (by hand, or an older Metabase) stays dirty until exported back, and a plain `import` refuses meanwhile. After upgrading Metabase, commit the format change once: with nothing else in `mb git-sync dirty`, `mb git-sync export -m "Metabase format update"` from a read-write instance to the tracked branch, reviewing the diff as format only. A read-only instance stays dirty until a read-write one on its version pushes.

<!-- /requires -->

## Import (remote → instance)

```bash
mb git-sync import --branch <branch> --profile <n>
# Default flags: --wait, polling --interval 2000 --timeout 600000
```

Pulls the configured branch and applies it to the instance. Polls until the task reaches a terminal status: `successful`, `errored`, `cancelled`, `timed-out` or `conflict`.

| Flag              | Purpose                                                                              |
| ----------------- | ------------------------------------------------------------------------------------ |
| `--branch <name>` | Defaults to the branch git-sync tracks; override per-call.                           |
| `--no-wait`       | Return as soon as the task is queued; combine with `mb git-sync wait` later.         |
| `--force`         | **Discards local Metabase-side dirty changes** (lossy). Confirm with the user first. |

Workflow:

1. Read state (above) — confirm `is_dirty: false` (or `--force` is intended).
2. `git-sync import --branch <branch>` — runs to terminal status by default.

<!-- requires: remoteSyncRemoteChanges -->

Between the two, confirm `has-remote-changes` reports `has_changes: true`.

<!-- /requires -->

<!-- requires: remoteSyncChangesCache -->

Cached: `--force-refresh` after your own push.

<!-- /requires -->

<!-- requires: remoteSyncMerge -->

### Pull without discarding local work

`mb git-sync import --merge` keeps un-pushed local changes and folds the remote's in by a three-way merge, where a plain import refuses on a dirty instance and `--force` discards the local work. Entities changed on both sides end the task in `conflict` without touching local state; the conflicting entities are listed in the task's `conflicts`. It does not combine with `--force`.

<!-- /requires -->

<!-- requires: remoteSyncMergeNeedsBase -->

No merge base (a rewritten remote history, or an instance that has never synced) also ends it in `conflict`.

<!-- /requires -->

<!-- requires: remoteSyncMergeFromEmptyBase -->

With no merge base (a rewritten remote history, or an instance that has never synced) it merges against an empty one: an entity on one side only is kept, so a deletion on either side is undone.

<!-- /requires -->

## Export (instance → remote)

```bash
mb git-sync export -m "commit message" --branch <branch> --profile <n>
```

Pushes Metabase-side changes to the remote; without `-m` the server picks the commit message. Defaults to `--wait`.

| Flag                | Purpose                                                                   |
| ------------------- | ------------------------------------------------------------------------- |
| `--branch <name>`   | Defaults to the branch git-sync tracks. For a new branch, see "Branches". |
| `-m, --message <s>` | Commit message.                                                           |
| `--force`           | Force-push / overwrite remote. Confirm with the user.                     |
| `--no-wait`         | Don't poll.                                                               |

Workflow:

1. **Branch guard** (below) — confirm the instance isn't tracking `main`/`master`, or that the user has explicitly accepted exporting to it.
2. Read state (above) — confirm `is-dirty` reports there's something to export. Syncing to this repo (`file://`): `references/this-repository.md`.
3. `git-sync export -m "..."` — pushes and polls.
4. Pull; read `git log --stat` (renames and format changes come too). (Optional) `git-sync status`: `is_dirty: false`.

<!-- requires: remoteSyncBranchGuard -->

`--branch` only asserts the branch you believe is tracked: the server rejects any other with a 409 naming the current one. Left out, the CLI reads the tracked branch first and refuses when none is tracked or the caller is not an admin.

<!-- /requires -->

<!-- requires: remoteSyncMerge -->

### Merge when the remote moved on

`mb git-sync export --merge -m "..."` folds the remote's changes in by a three-way merge, pushes the result and reconciles it into Metabase, where a plain export ends in a `conflict` task. Entities changed on both sides still end it in `conflict` and write nothing. It does not combine with `--force`.

<!-- /requires -->

<!-- requires: remoteSyncMergeNeedsBase -->

A rewritten remote history also ends it in `conflict`.

<!-- /requires -->

<!-- requires: remoteSyncMergeFromEmptyBase -->

With no merge base it merges against an empty one, as an import does; a never-synced instance counts all the remote holds as remote changes.

<!-- /requires -->

<!-- requires: remoteSyncExportPreflight, remoteSyncMerge -->

### Preview the push first

```bash
mb git-sync export-preflight --profile <n> --json   # → {has_changes, clean, conflicts, summary, force_push_casualties, reason}
```

A dry run against the live remote, writing nothing. Read it between the state check and the export:

- **`has_changes: false`**: the remote has not moved past the last sync. `export -m "..."` applies as-is.
- **`has_changes: true`, `reason: null`**: the remote moved on. `clean` says whether a three-way merge would apply; `conflicts` names the entities changed on both sides; `summary` counts what a merge would fold in. `clean: true`: `export --merge -m "..."`. `clean: false`: the conflicts need the user's call between the three options under "After a `conflict` task". A plain `export` ends in a `conflict` task.
- **`reason: "history-rewritten"`**: the remote was force-pushed or rebased, so there is no merge base.

`force_push_casualties` is reported on every answer: it is the remote content a force push would discard instead of merging, so read it before ever passing `--force`.

<!-- /requires -->

<!-- requires: remoteSyncMergeNeedsBase -->

With no merge base only `export --force` can push, with the user's explicit go-ahead. A never-synced instance also reads `has_changes: false` with empty casualties, yet `export --force` then replaces the remote's managed directories wholesale: check the remote first.

<!-- /requires -->

<!-- requires: remoteSyncMergeFromEmptyBase -->

With no merge base the fields describe a merge against an empty base, so a never-synced instance reads `has_changes: true` while the remote holds anything, and a clean merge still undoes deletions on either side: confirm with the user before `export --merge`.

<!-- /requires -->

<!-- requires: remoteSyncExportPreflight, remoteSyncMerge -->

Read the preflight before every export: an export that finds the divergence itself ends in `conflict`, and after that these fields can't be trusted (below).

### After a `conflict` task

Never answer a conflict with a retry. A task that ends in `conflict` may make the server count the remote commit it saw as synced; the server version does not say whether it does. If it does, `has-remote-changes` and `export-preflight` report nothing pending, `force_push_casualties` comes back empty, and a retried `export`, `export --merge` or `import --merge` succeeds without bringing the remote's changes into Metabase; a later full or forced export can then overwrite them on the remote. So don't decide from those reads. Take the user's call between:

- **The remote's side:** `import --force`. Discards Metabase's un-pushed work.
- **Metabase's side:** `export --force`. Overwrites the remote, and its casualties can't be previewed after a conflict: show the user the remote's commits since the last export in git first.
- **Both, through a reviewed PR:**
  1. Note the tracked branch from `mb git-sync status --json` (`branch`): this is `<original>`.
  2. Export Metabase's state to a new branch `<name>` and track it ("Branches").
  3. `mb git-sync import --force`, which reloads the instance from `<name>`.
  4. Open a PR from `<name>` into `<original>` and review its diff before it merges. If the server counted the conflict as synced, `<name>` starts at the remote's tip, so the PR can undo the remote's edits to the conflicting entities without a git conflict: restore any such edit in the PR.
  5. Once the PR merges, `mb git-sync import --branch <original>` tracks the original branch again and loads the merged result.

<!-- /requires -->

### Branch guard: don't export to main/master without confirmation

Exporting to `main` or `master` commits team-shared content directly. Before `git-sync export`, read the tracked branch (`mb git-sync status --profile <n> --json | jq -r '.branch'`). If it is `main`/`master`, ask the user with your agent's question tool whether to export to a feature branch instead (suggest a name such as `agent/<task>` and follow "Branches") or to proceed on it. Skip the question only when the user already named the branch; never silently default to whatever branch git-sync tracks.

## Branches

```bash
mb git-sync branches --profile <n> --json        # list remote branches
mb git-sync create-branch <name> --profile <n>   # `tracked`: whether sync switched to it
```

To export Metabase's state to a new branch `<name>` that starts at the last synced commit, and track it, the safe move when the instance has work you don't want to lose but you need another branch (`import` would discard, `export --force` would overwrite):

<!-- requires: remoteSyncStashFromLastSync -->

```bash
mb git-sync stash --new-branch <name> -m "..." --profile <n>
```

<!-- /requires -->

<!-- requires: remoteSyncCreateBranchSwitchesBranch -->

```bash
mb git-sync create-branch <name> --profile <n>   # starts at the last synced commit, tracked
mb git-sync export -m "..." --profile <n>
```

Not `stash`: it starts the branch at the tracked tip, so once the remote has moved past the last sync its export is refused or ends in `conflict`.

<!-- /requires -->

<!-- requires: remoteSyncWorktrees -->

To work on an existing branch beside the main app: `mb worktree create --branch <name>`, then `--worktree <id>` on every command, `git-sync import` first (it starts empty); git-sync there tracks that branch. Without `--worktree` you work where `mb worktree checkout` put you; `--worktree main` is the main app.

<!-- /requires -->

## Polling and cancelling

```bash
mb git-sync wait --profile <n>             # block on the in-flight task
mb git-sync cancel-task --profile <n>      # cancel the in-flight task
```

`wait` follows `import --no-wait` / `export --no-wait`; `cancel-task` abandons a hung task.

## Adding / removing a directory (collection) to sync

The set of directories under sync is governed by which **collections** carry `is_remote_synced: true`. Flagged collections serialize, each to its own folder under `collections/` in the repo; so do the unflagged ones above (a data app's collection can't be flagged). Everything else is local-only. Toggle one collection at a time:

```bash
mb git-sync add-collection    <collection-id> --profile <n> --json
mb git-sync remove-collection <collection-id> --profile <n> --json
```

`<collection-id>` is a **positive integer** (no nano-id, `root` or `trash`), from `collection list`.

Both return `{ success: true }`, plus `task_id` if a follow-up task started.

**Cascade.** A toggle cascades to every descendant by `location` prefix; there is no per-leaf-only mode.

<!-- requires: remoteSyncFlagsAnyCollection -->

`add-collection 4` flips `4` plus every collection nested under it; `remove-collection 4` is the symmetric inverse.

<!-- /requires -->

<!-- requires: remoteSyncExportsTopLevelCollectionsOnly -->

An export carries only flagged top-level collections, each with its subtree: a flagged collection under an unflagged one stays out of the repo, so flag its top-level ancestor.

<!-- /requires -->

<!-- requires: remoteSyncFlagsTopLevelOnly -->

Only a top-level collection that isn't personal can be toggled (400 `Only top-level collections that are not personal can be synced.`), and the Library always syncs: removing it answers 400.

<!-- /requires -->

**Mode prerequisite.** The server rejects toggles while the sync type is `read-only` (the install default; `mb git-sync status --json` reports it as `sync_type`). If `mb git-sync add-collection 12` answers 400 naming read-only, switch first with:

```bash
mb setting set remote-sync-type '"read-write"' --profile <n>
```

Switch back to `read-only` only once `mb git-sync dirty` is empty (export first), or with the user's explicit go-ahead to lose what it lists.

<!-- requires: remoteSyncReadOnlyForcesImport -->

The server does not refuse a dirty switch: a read-only instance force-imports the tracked branch, at once when the switch goes through the remote-sync settings and on every restart, discarding un-exported changes.

<!-- /requires -->

**Verifying the result.** `mb git-sync status --json` lists the flagged collections under `synced_collections`.

## Moving content into or out of a synced collection

Create content meant to be versioned in the synced collection from the start; nothing reaches git until `git-sync export`.

Synced content may only depend on synced content. What counts as a dependency:

- **Card:** the cards it is built on (source model, question, or metric), cards referenced as `{{#id}}` in native SQL, the card behind a filter's value source (`values_source_config.card_id`), and snippets — a snippet counts as synced only when the Library is.
- **Dashboard:** every dashcard's card, `series` cards, cards in parameter mappings and parameter value sources, actions, and the cards and dashboards a link card points to.
- Warehouse tables never count: a card on a raw table moves freely.

Three ways through:

1. **Bottom-up.** Move the sources first — models, then metrics, then the questions built on them — and the dashboard last. `card update <id> --body '{"collection_id":<synced-id>}'`, then `dashboard update <id> --body '{"collection_id":<synced-id>}'`.
2. **The whole containing collection.** `mb collection update <id> --parent-id <synced-id>` moves the whole subtree at once, so references inside it stay in scope.
3. **Dashboard questions.** A card created with `dashboard_id` (and the dashboard's `collection_id`) moves with its dashboard in the same transaction.

<!-- requires: remoteSyncDependenciesCheckedOnWrite -->

Creating a card, dashboard, document, or collection in a synced collection, moving one in, or updating one inside it walks its dependencies, and the server refuses with 400 `Uses content that is not remote synced.` if any of them sits outside sync scope. The error lists the blocking content as bare ids with no model type (`Uses content that is not remote synced: ids 412, 77. …`) — these are the dependencies to move first. Most are cards (`mb card get <id>`); otherwise try `mb dashboard get <id>` or `mb snippet get <id>`.

The reverse holds too: archiving something, or moving it out of sync scope, is refused with 400 `Used by remote synced content.` while synced content still depends on it. The error names the dependents by model and id (`Used by remote synced content: Card 12, Dashboard 3. …`); move or archive those first, or leave the dependency in place.

<!-- /requires -->

<!-- requires: remoteSyncDependenciesCheckedOnSync -->

Writes are not refused for this. The export fails instead, as does an import that keeps local work, naming each break: `<entity> uses <model> <entity-id>, which isn't synced. Sync it too, or remove the reference.` A sync toggle that would leave such a dependency is refused with 400 `Synced content uses content that isn't synced.`; its `unsynced_dependencies` lists each dependency with what uses it.

<!-- /requires -->

<!-- requires: dependencyGraph -->

To plan the order before the first move, `mb dependency graph dashboard <id> --json` (or `card <id>`) lists everything the entity reads from; every card and snippet node outside the synced collection moves first.

<!-- /requires -->

<!-- requires: library -->

## Published table metadata (Library) and sync scope

Table and field metadata — table/field descriptions, semantic types (`type/PK`, `type/FK`), FK targets, plus segments and measures on the table — serializes for **Library-published tables only**, under `databases/<db>/schemas/<schema>/tables/<table>/…` in the repo. Eligibility is two-gated: the table must be published (`mb library publish`), **and** Library Data must be synced. An ordinary warehouse table, or a transform's target table that isn't published, never serializes — a transform's YAML carries only the transform definition (query, target, description), not the output table's field metadata.

<!-- /requires -->

<!-- requires: library, remoteSyncFlagsAnyCollection -->

Flag the Library root, as Data alone leaves out Metrics, Dashboards, snippets, data actions and glossary. The classic trap: publish tables, write field metadata, then `git-sync dirty` comes back empty and nothing lands in the repo. It means the Library collection isn't in the sync scope. Check the scope (`synced_collections` in `status`), then:

```bash
mb collection list --profile <n> --json                            # the "type": "library" entry's id
mb git-sync add-collection <library-id> --profile <n>
mb git-sync export -m "..." --profile <n>
```

Flagging the collection records it for the next export, which serializes its current content — including already-published tables and their field metadata. `dirty` does not list the table and field metadata written before the flag; the export still serializes them. `mb library publish` prints a reminder when the target collection is outside the sync scope on an instance with a configured remote.

<!-- /requires -->

<!-- requires: library, remoteSyncFlagsTopLevelOnly -->

The Library always syncs. An empty `git-sync dirty` after publishing tables and writing their metadata means remote sync isn't set up (`dirty` then answers an empty list), or the table isn't published.

<!-- /requires -->

## Don't (git-sync-specific)

- Don't turn instance-side changes into hand-written repo files (see the top of this skill): files pushed behind Metabase's back race its own sync tasks.
- Don't conclude from an empty `dirty` list that a change type isn't tracked. `dirty` covers only _eligible_ objects; the usual cause is scope (the collection isn't flagged — see "Published table metadata"), not capability. Check `synced_collections` in `status` before concluding.
- Don't run `git-sync import --force` or `git-sync export --force` without explicit user confirmation. Both are lossy — `--force` import discards instance-side work, `--force` export overwrites the remote branch.
- Don't drive `git-sync` against an instance without remote sync configured (`mb git-sync status --profile <n> --json` reports `remote_configured: false`). Import, export, has-remote-changes and export-preflight then fail, refused by the CLI (`git-sync tracks no branch`) or answered 400 by the server (`Remote sync is not configured.` or `Remote sync isn't set up.`).
- Don't leave direct writes (`card create`, `transform create`) unexported: follow them with `git-sync export -m "..."` so the instance and repo don't drift.
- Don't retry a refusal or failed export that names unsynced content unchanged: bring what it lists into sync first (see "Moving content into or out of a synced collection").
- Don't mark a collection synced with `mb setting set`: use `add-collection` / `remove-collection`.
