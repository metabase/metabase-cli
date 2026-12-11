# @metabase/env

`mb-env` boots a throwaway local Enterprise Metabase, loads one commit of a content repository into it, runs one command against it, and stops it when the command exits.

```sh
mb-env fetch --metabase 1.66.0.7-beta
mb-env doctor --metabase 1.66.0.7-beta
mb-env run --metabase 1.66.0.7-beta --content git:HEAD -- mb transform list --json
mb-env run --jar ./metabase.jar --sha256 <hex> --content git:HEAD -- mb transform list --json
```

## `run`

- `<command>` runs with `MB_URL` and `MB_API_KEY` set to the throwaway Metabase, so every `mb` call it makes reaches that Metabase, even `mb -p prod`. `MB_PREMIUM_EMBEDDING_TOKEN`, `OP_SERVICE_ACCOUNT_TOKEN`, `METASTORE_DEV_SERVER_URL`, `MB_WORKTREE_ID` and `METABASE_WORKTREE_ID` are removed from its environment. If `mb` is on `PATH`, `mb-env` logs the run's own profile out at the end, in case `<command>` logged in.
- `--metabase <release>` runs a pinned release's jar from the cache that `fetch` fills. A release the cache lacks exits 3 and names the `mb-env fetch` to run. `--jar <path> --sha256 <hex>` runs any local jar instead.
- `--content git:<ref>` loads the commit `<ref>` names in the current directory's repository through remote sync, read-only, on a branch `<command>` cannot repoint. A shallow clone works. Without `--content`, Metabase starts empty. Metabase boots on an empty commit and imports `<ref>` after setup, because 1.64 and 1.65 import the tracked branch as they boot.
- `--boot-timeout` takes a time such as `90s`, `5m` or `1h` (default `5m`).
- Requirements: Java (`$JAVA_HOME/bin/java`, else `java` on `PATH`, which may be a version manager's shim), an Enterprise jar, git, and, with `--content`, a license token with `remote_sync` in `MB_PREMIUM_EMBEDDING_TOKEN`. A staging token also needs `MB_RUN_MODE=dev`, which opens `/api/testing` without sign-in on loopback; `mb-env` passes `MB_RUN_MODE` and `METASTORE_DEV_SERVER_URL` on to Metabase and warns about a run mode other than `prod`.
- An interrupt (Ctrl-C, SIGTERM, SIGHUP) stops `<command>` with SIGTERM, then SIGKILL 10 s later if it is still running, then stops Metabase and deletes its folder. A second interrupt ends `mb-env` at once.
- Even after `kill -9` of `mb-env`, a lifeline stops Metabase and deletes its folder.
- macOS and Linux only.

## `fetch` and the pinned releases

`mb-env fetch --metabase <release>` downloads the release's Enterprise jar from downloads.metabase.com into the cache and checks it against the SHA-256 that `mb-env` pins for it. A jar takes its name in the cache only once its SHA-256 matches, so the cache never holds a partial or a wrong jar. A cached jar that matches is kept; one that does not is downloaded again.

| Release         | SHA-256                                                            |
| --------------- | ------------------------------------------------------------------ |
| `1.64.11`       | `4644f12b131a084cdb6dba58a803493472d3f903ea4e845b1a2ea613f139fa80` |
| `1.65.9`        | `c5007e1deb4aff6d7815b30653043d1a0ca2c07f9967b426ecfd3e525233b69e` |
| `1.66.0.7-beta` | `c9ea1d2a8e00a95fcf44eefe8a734b4b4bdaceb83ec2721eddfb2ed235423684` |

- A release is a full version. A floating one such as `1.65` names no single jar and exits 2.
- The cache is `$XDG_CACHE_HOME/mb-env` when `XDG_CACHE_HOME` is an absolute path, else `~/Library/Caches/mb-env` on macOS and `~/.cache/mb-env` elsewhere.

## `doctor`

`mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--config <file>]` checks what a run needs and exits 3 if a check fails:

| Check   | Fails when                                                                 | Warns when         |
| ------- | -------------------------------------------------------------------------- | ------------------ |
| `java`  | No Java, or Java older than 21                                             | Java older than 25 |
| `token` | `MB_PREMIUM_EMBEDDING_TOKEN` is not set                                    |                    |
| `jar`   | The named jar is missing or has another SHA-256 (only when a jar is named) |                    |
| `mb`    |                                                                            | No `mb` on `PATH`  |
| `op`    | The config names an `op://` reference and no `op` is on `PATH`             |                    |

`doctor` checks for what `run --content` needs, so a missing token fails it even though a run without `--content` needs none. It checks that the token is set, not what it grants: Metabase checks its features when it boots.

## `--config <file>`

A YAML file sets any of `metabase`, `jar`, `sha256`, `content` and `boot-timeout`, named as the flags are. A flag overrides the file; a flag that names a jar overrides all three jar settings. A `jar` path is relative to the file. A field the file does not know, such as `password`, `token`, `api_key` or `url`, exits 2: no field holds a secret value. `db` lists `<name>=<secret reference>` entries for `--db`; `run` refuses it until `--db` exists, and `doctor` checks for `op` when one is an `op://` reference. `mb-env` reads only the file `--config` names, never one it finds.

```yaml
metabase: 1.65.9
content: git:origin/main
boot-timeout: 10m
```

## `--json`

`--json` writes one JSON object per line to stderr instead of text, so `<command>` keeps stdout. `<command>`'s own stderr goes to the same stream. Each event carries `mb ci run`'s envelope: `type`, `seq` (from 0), `job` (one id per invocation) and `at`. The first event, `env.start`, carries `"v": 1`. No event carries an API key. An error in the arguments comes before `--json` is read, so it is text.

| Event                | Fields                                             |
| -------------------- | -------------------------------------------------- |
| `env.start`          | `v`, `command` (`run`, `fetch`, `doctor`)          |
| `env.warning`        | `message`                                          |
| `env.fetch.start`    | `release`, `url`, `path`                           |
| `env.fetched`        | `release`, `path`, `sha256`, `downloaded`          |
| `env.doctor.check`   | `check`, `status` (`ok`, `warn`, `fail`), `detail` |
| `env.jvm.start`      | `pid`, `run_dir`                                   |
| `env.healthy`        | `url`                                              |
| `env.imported`       | `ref`, `commit`                                    |
| `env.command.start`  | `argv`                                             |
| `env.command.exit`   | `command`, `code`                                  |
| `env.command.killed` | `command`, `signal`                                |
| `env.stopped`        | `run_dir`                                          |
| `env.error`          | `stage` (null when no stage claims it), `message`  |
| `env.interrupted`    |                                                    |
| `env.end`            | `exit_code`, `ms`                                  |

## Exit codes

| Code | Meaning                                                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `<command>` exited 0, the jar is fetched, or every doctor check passed                                                                                                                                                                                            |
| 1    | An unclassified failure                                                                                                                                                                                                                                           |
| 2    | A bad flag or config file, a floating or unpinned release, or a command with no `run` before `--`                                                                                                                                                                 |
| 3    | No Java or a `java` that does not run, a missing jar, a SHA-256 mismatch, a release not in the cache, a ref that names no commit, a run's repository that could not be made, no `<command>` on `PATH`, no license token for `--content`, or a failed doctor check |
| 4    | The download failed, or its SHA-256 differs from the pin                                                                                                                                                                                                          |
| 5    | Metabase exited before it was healthy, missed `--boot-timeout`, or exited during setup, the import or `<command>`                                                                                                                                                 |
| 6    | Setup or the API key failed                                                                                                                                                                                                                                       |
| 7    | The settings read back wrong, the commit could not be copied into the run's repository, or the import failed or loaded another commit                                                                                                                             |
| 10   | `<command>` exited non-zero, died from a signal, or could not start                                                                                                                                                                                               |
| 130  | Interrupted, however `<command>` then ended                                                                                                                                                                                                                       |

`mb-env` does not pass `<command>`'s own exit code through: a command that exits 5 would read as a failed boot.
