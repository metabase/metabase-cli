# @metabase/env

`mb-env` boots a throwaway local Enterprise Metabase and loads one commit or working tree of a content repository into it. `mb-env run` runs one command against it and stops it when the command exits. `mb-env up` keeps it running as an `mb` profile until you stop it. `mb-env fetch` downloads a pinned Metabase release, and `mb-env doctor` checks what a run needs.

```sh
mb-env fetch  --metabase 1.66.0.7-beta
mb-env doctor --metabase 1.66.0.7-beta
mb-env run    --metabase 1.66.0.7-beta --content git:HEAD -- mb transform list --json
mb-env run    --jar ./metabase.jar --sha256 <hex> --content file:. \
  --db Warehouse=op://Engineering/warehouse-dev/url -- mb transform list --json
mb-env up     --metabase 1.66.0.7-beta --content file:. --save-profile wt-a
mb-env run    --config mb-env.config.yml --json -- mb ci run --base origin/main
```

macOS and Linux only. Every command writes its own output to stderr, so `<command>` keeps stdout.

## Help, version and refusals

- `mb-env`, `mb-env --help`, `mb-env -h` and `mb-env help` print the commands, the pinned releases, a `--config` example and the exit codes. `mb-env <command> --help`, `-h` or `mb-env help <command>` print that command's options, its `--json` events and the exit codes it can end with. Help goes to stdout and exits 0.
- `mb-env --version` and `mb-env -V` print `@metabase/env`'s version and exit 0.
- A usage error (exit 2) is one line, `mb-env: usage failed: ...`, then `mb-env: Run "mb-env <command> --help" for usage.` and the exit line. Under `--json` it is `env.error` (whose `message` is that one line), `env.usage` (naming the help) and `env.end`, even when the arguments themselves are refused. No refusal quotes an argument.

## Choosing the Metabase: `--metabase` or `--jar`

`run`, `up` and `doctor` take one of:

- `--metabase <release>`: a pinned release from the cache that `fetch` fills. A release the cache lacks exits 3 and names the `mb-env fetch` to run; `run` never downloads.
- `--jar <path> --sha256 <hex>`: any local Enterprise jar. A SHA-256 mismatch exits 3.

`mb-env fetch --metabase <release>` downloads the release's jar from downloads.metabase.com and checks it against the SHA-256 `mb-env` pins for it. The jar takes its name in the cache only once its SHA-256 matches, so the cache never holds a partial or a wrong jar. A cached jar that matches is kept; one that does not is downloaded again. A failed download or a mismatch exits 4.

| Release         | SHA-256                                                            |
| --------------- | ------------------------------------------------------------------ |
| `1.64.11`       | `4644f12b131a084cdb6dba58a803493472d3f903ea4e845b1a2ea613f139fa80` |
| `1.65.9`        | `c5007e1deb4aff6d7815b30653043d1a0ca2c07f9967b426ecfd3e525233b69e` |
| `1.66.0.7-beta` | `c9ea1d2a8e00a95fcf44eefe8a734b4b4bdaceb83ec2721eddfb2ed235423684` |

- A release is a full version. A floating one such as `1.65` names no single jar and exits 2.
- The cache is `$XDG_CACHE_HOME/mb-env` when `XDG_CACHE_HOME` is an absolute path, else `~/Library/Caches/mb-env` on macOS and `~/.cache/mb-env` elsewhere.
- Remote sync's settings are named `remote-sync-*` on 1.64 and 1.65 and `git-sync-*` on 1.66, and a jar does not say which before it boots, so `mb-env` sets both. 1.64 and 1.65 import the tracked branch as they boot, so Metabase boots on an empty commit and gets the content after setup.

## `mb-env run`

```sh
mb-env run (--metabase <release> | --jar <path> --sha256 <hex>) [options] -- <command> [args...]
```

- `<command>` runs with `MB_URL` and `MB_API_KEY` set to the throwaway Metabase, so every `mb` call it makes reaches that Metabase, even `mb -p prod`. `MB_PREMIUM_EMBEDDING_TOKEN`, `OP_SERVICE_ACCOUNT_TOKEN`, `OP_CONNECT_TOKEN`, every `OP_SESSION_*`, `METASTORE_DEV_SERVER_URL`, `MB_WORKTREE_ID`, `METABASE_WORKTREE_ID` and each variable an `env:` reference names are removed from its environment. If `mb` is on `PATH`, `mb-env` logs the run's own profile out at the end, in case `<command>` logged in.
- `--content git:<ref>` loads the commit `<ref>` names in the current directory's repository through remote sync, read-only, on a branch `<command>` cannot repoint. A shallow clone works. Without `--content`, Metabase starts empty.
- `--content file:<path>` loads the directory as it is on disk, uncommitted edits included. Inside a git work tree, that is every tracked file still on disk and every untracked file git does not ignore; elsewhere, every file a `.gitignore` does not exclude. The snapshot is committed in the run's own repository: the person's repository, index and working tree are only read.
- `--db <name>=<reference>` connects a postgres database named `<name>`, and is repeatable. The reference names where the connection URL is kept, never the URL itself: `env:<VAR>` (a variable in `mb-env`'s environment, as CI secrets are; not an `MB_` one), `op://<vault>/<item>/<field>` (read with the 1Password CLI, `op read`) or `keychain:<service>/<account>` (the macOS Keychain through `security`, or the Secret Service through `secret-tool`, with `service` and `account` attributes). A name holds no `:`, `/`, `@`, `?`, `#`, `%` or `\`; an `op://` path holds letters, digits, spaces, `.`, `_` and `-`, and a keychain service and account hold letters, digits, `.`, `_` and `-`, so no connection URL reads as a reference. A literal URL exits 2. `sslmode` in the URL sets Metabase's SSL settings, `prefer` when absent, as libpq has it; other query parameters go to the driver, and a `password` or `sslpassword` among them is masked too. Each database is connected and synced before the content loads, so content finds it by name.
- No usage refusal quotes an argument, so a URL typed out of place is never printed: a refusal names the argument's place. Each resolved URL and password is masked in everything `mb-env` writes, text or `--json`, Metabase's log tail included.
- Before setup and before any credential leaves `mb-env`, the server on the port must report the random instance id `mb-env` gave its JVM on stdin (`analytics-uuid`, which Metabase's API cannot change). Any other listener fails the run with exit 5.
- Metabase may connect to databases on any network, this machine included (`MB_WAREHOUSE_ALLOWED_NETWORKS=allow-all`), which a license with `hosting` would otherwise refuse.
- `--boot-timeout` takes a time between `1s` and `24h`, such as `90s`, `5m` or `1h` (default `5m`).
- Requirements: Java (`$JAVA_HOME/bin/java`, else `java` on `PATH`, which may be a version manager's shim), an Enterprise jar, git, and, with `--content`, a license token with `remote_sync` in `MB_PREMIUM_EMBEDDING_TOKEN`. A staging token also needs `MB_RUN_MODE=dev`, which opens `/api/testing` without sign-in on loopback; `mb-env` passes `MB_RUN_MODE` and `METASTORE_DEV_SERVER_URL` on to Metabase and warns about a run mode other than `prod`.
- `<command>` shares `mb-env`'s stdin, stdout and stderr, in a process group and session of its own, so it has no controlling terminal: a program that opens `/dev/tty` itself, such as a password prompt, cannot. An interrupt (Ctrl-C, SIGTERM, SIGHUP) reaches it through `mb-env`: SIGTERM to its whole process group, then SIGKILL 10 s later to whatever is left, then `mb-env` stops Metabase and deletes its folder. A second interrupt ends `mb-env` at once.
- Even after `kill -9` of `mb-env`, a lifeline stops Metabase and deletes its folder.
- `<command>` gets an admin API key. A hostile command can point a connected database at a host of its own, and Metabase then sends that host the stored password. Run as `<command>` only what you would trust with the database's credentials.

## `mb-env up`: one Metabase for a session

```sh
mb-env up --metabase 1.66.0.7-beta --content file:. --save-profile wt-a &
# wait for: mb-env: ready: mb -p wt-a reaches http://127.0.0.1:<port>; pid <pid> reloads ...
mb -p wt-a transform list --json
kill -USR1 <pid>    # load the edited files again
kill <pid>          # stop Metabase and remove the wt-a profile
```

`up` takes the same options as `run`, `--config` and `--json` included, and `--save-profile <name>` in place of `-- <command>`.

- **Before it boots, and again just before its login,** `up` refuses with exit 2 if the `mb` profile `<name>` exists already, because `mb auth login` would overwrite it. The second check catches another `up` with the same name that saved it during this one's boot. It asks `mb auth status -p <name> --json`, which reads the profile and contacts no server. The message names the command that removes the profile. `up` also needs `mb` 0.5.2 or later on `PATH` (exit 3 otherwise): older releases take `--api-key -` for the key itself.
- **Once Metabase is set up and holds the content,** `up` saves the profile with `MB_CLI_DISABLE_KEYRING=1 mb auth login --url <url> -p <name> --api-key -`. The admin API key goes through the login's stdin, never its arguments, and stays in `profiles.json` (mode 0600), out of the OS keychain. The login runs without the caller's `MB_URL`, `MB_API_KEY`, `MB_PROFILE` or `MB_WORKTREE_ID` (nor their `METABASE_` names), so it saves no worktree and no other Metabase.
- **The ready line** (`env.ready` under `--json`) names the profile, the URL and the pid to signal.
- **`SIGUSR1` loads the content again** as its `--content` names it now. For `file:<path>`, that is a new snapshot of the directory, edits and deletions included. For `git:<ref>`, it is the commit `<ref>` names now, even one that does not descend from the last. Signals that arrive during a load fold into one more load after it, so two loads never overlap and the last edit is always loaded. A load that fails, such as one with a YAML file Metabase cannot read, says why on stderr. Metabase keeps the content it had, so you can fix the file and send `SIGUSR1` again. Without `--content`, there is nothing to load.
- **`SIGINT`, `SIGTERM` or `SIGHUP`** stops Metabase and deletes its folder. Then, if `mb auth status -p <name> --json` still shows the profile pointing at this Metabase, `up` removes it with `mb auth logout -p <name> --yes`. A profile that points elsewhere by then, saved again by another `up` or by you, is left alone with a warning. `up` exits 0. If Metabase exits on its own, `up` cleans up the same way and exits 5. Every `mb` and `git` call `up` makes stops at the first signal; the cleanup calls after it have 10 seconds each.
- **After `kill -9` of `up`,** the lifeline still stops Metabase and deletes its folder, but the profile stays, pointing at a dead port. The next `up` with that name exits 2 and names the logout. `up` never removes a profile that its own login did not write.

## `mb-env doctor`

```sh
mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--db <name>=<reference> ...] [--config <file>] [--json]
```

`doctor` checks what `run --content` needs and exits 3 if a check fails:

| Check   | Fails when                                                                     | Warns when         |
| ------- | ------------------------------------------------------------------------------ | ------------------ |
| `java`  | No Java, or Java older than 21                                                 | Java older than 25 |
| `token` | `MB_PREMIUM_EMBEDDING_TOKEN` is not set                                        |                    |
| `jar`   | The named jar is missing or has another SHA-256 (only when a jar is named)     |                    |
| `mb`    |                                                                                | No `mb` on `PATH`  |
| `op`    | A `--db` or config `db` entry is an `op://` reference and no `op` is on `PATH` |                    |

`doctor` checks that the token is set, not what it grants: Metabase checks its features when it boots. It refuses a literal connection URL in `--db` or a config's `db` with exit 2, as `run` does.

## `--config <file>`

A YAML file sets any of `metabase`, `jar`, `sha256`, `content`, `db` (a list of `<name>=<reference>`) and `boot-timeout`, named as the flags are; `run`, `up`, `fetch` and `doctor` all read it. A flag overrides the file; a flag that names a jar overrides all three jar settings. A `jar` path is relative to the file; `content`, as with the flag, to the working directory. `mb-env` reads only the file `--config` names, never one it finds.

```yaml
metabase: 1.65.9
content: git:origin/main
db:
  - Warehouse=env:WAREHOUSE_URL
boot-timeout: 10m
```

A field the file does not know, such as `password`, `token`, `api_key` or `url`, exits 2, and so does a `db` entry that is a literal URL: no field holds a secret value. `db` is a list, never a map; a map exits 2 with the list it should be. A file that does not parse is refused with the parser's code and the line and column, never the text on that line.

## `--json`

`--json` writes one JSON object per line to stderr instead of text. `<command>`'s own stderr goes to the same stream, so a reader skips lines that are not `mb-env`'s. Each event carries `mb ci run`'s envelope: `type`, `seq` (from 0), `job` (one id per invocation) and `at`. The first event, `env.start`, carries `"v": 1` and the command. Every string an event carries is masked as the text is. A refusal of the arguments themselves is events too when `--json` is among them, and text otherwise.

| Event                 | Fields                                                                                | When                                          |
| --------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------- |
| `env.start`           | `v`, `command` (`run`, `up`, `fetch`, `doctor`, or null when the arguments name none) | First                                         |
| `env.fetch.start`     | `release`, `url`, `path`                                                              | `fetch` starts a download                     |
| `env.fetched`         | `release`, `path`, `sha256`, `downloaded`                                             | The cache holds the pinned jar                |
| `env.doctor.check`    | `check`, `status` (`ok`, `warn`, `fail`), `detail`                                    | Each `doctor` check                           |
| `env.snapshotted`     | `content`, `commit`                                                                   | A `file:` snapshot is committed               |
| `env.jvm.start`       | `pid`, `run_dir`                                                                      | The JVM starts                                |
| `env.healthy`         | `url`                                                                                 | Metabase is healthy and passed the port proof |
| `env.connected`       | `database`                                                                            | A `--db` database is connected                |
| `env.imported`        | `content`, `commit`                                                                   | The content is loaded                         |
| `env.command.start`   | `argv`                                                                                | `run` starts `<command>`                      |
| `env.command.exit`    | `command`, `code`                                                                     | `<command>` exited                            |
| `env.command.killed`  | `command`, `signal`                                                                   | A signal ended `<command>`                    |
| `env.ready`           | `profile`, `url`, `pid`                                                               | `up` serves its profile                       |
| `env.reload.start`    |                                                                                       | `up` got SIGUSR1                              |
| `env.reloaded`        | `content`, `commit`                                                                   | The reload loaded the content                 |
| `env.reload.failed`   | `message`                                                                             | The reload failed; `up` keeps serving         |
| `env.reload.none`     |                                                                                       | `up` has no `--content` to reload             |
| `env.interrupt`       | `signal`                                                                              | The first interrupt                           |
| `env.stopped`         | `run_dir`, `stopped_jvm`                                                              | Metabase is stopped and its folder deleted    |
| `env.profile.removed` | `profile`                                                                             | A profile the run wrote is logged out         |
| `env.warning`         | `message`                                                                             |                                               |
| `env.error`           | `stage` (null when no stage claims it), `message`                                     | Before the exit it explains                   |
| `env.usage`           | `help`, the command that prints the usage                                             | After a usage error                           |
| `env.end`             | `exit_code`, `ms`                                                                     | Last                                          |

## Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `<command>` exited 0, `up` stopped on a signal, the jar is fetched, or every `doctor` check passed                                                                                                                                                                                                                                                                                                            |
| 1    | An unclassified failure                                                                                                                                                                                                                                                                                                                                                                                       |
| 2    | A bad flag or config file, a floating or unpinned release, a `--db` or config `db` entry that is not a secret reference, a command with no `run` before `--`, or an `up` whose `--save-profile` names an `mb` profile that exists                                                                                                                                                                             |
| 3    | No Java or a `java` that does not run, a missing jar, a SHA-256 mismatch, a release not in the cache, a ref that names no commit, a `file:` path that is no directory, a failed copy into the run's repository, no `<command>` on `PATH`, no `mb` 0.5.2 or later on `PATH` for `up`, no license token for `--content`, a `--db` reference that does not resolve to a postgres URL, or a failed `doctor` check |
| 4    | The download failed, or its SHA-256 differs from the pin                                                                                                                                                                                                                                                                                                                                                      |
| 5    | Metabase exited before it was healthy, missed `--boot-timeout`, failed the port proof, or exited during setup, the import, `<command>` or `up`                                                                                                                                                                                                                                                                |
| 6    | Setup or the API key failed, a database did not connect or sync, or `up`'s `mb auth login` failed                                                                                                                                                                                                                                                                                                             |
| 7    | The settings read back wrong, Metabase's own sync task never ended, or the import failed or loaded another commit                                                                                                                                                                                                                                                                                             |
| 10   | `<command>` exited non-zero, died from a signal, or could not start                                                                                                                                                                                                                                                                                                                                           |
| 130  | Interrupted, however `<command>` then ended, or `up` interrupted before it was ready                                                                                                                                                                                                                                                                                                                          |

`mb-env` does not pass `<command>`'s own exit code through: a command that exits 5 would read as a failed boot.
