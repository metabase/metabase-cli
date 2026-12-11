# @metabase/env

`mb-env` boots a throwaway local Enterprise Metabase, loads one commit of a content repository into it, runs one command against it, and stops it when the command exits.

```sh
mb-env run --jar ./metabase.jar --sha256 <hex> --content git:HEAD -- mb transform list --json
mb-env run --jar ./metabase.jar --sha256 <hex> --content file:. \
  --db Warehouse=op://Engineering/warehouse-dev/url -- mb transform list --json
```

- `<command>` runs with `MB_URL` and `MB_API_KEY` set to the throwaway Metabase, so every `mb` call it makes reaches that Metabase, even `mb -p prod`. `MB_PREMIUM_EMBEDDING_TOKEN`, `OP_SERVICE_ACCOUNT_TOKEN`, `OP_CONNECT_TOKEN`, every `OP_SESSION_*`, `METASTORE_DEV_SERVER_URL`, `MB_WORKTREE_ID`, `METABASE_WORKTREE_ID` and each variable an `env:` reference names are removed from its environment. If `mb` is on `PATH`, `mb-env` logs the run's own profile out at the end, in case `<command>` logged in.
- `--content git:<ref>` loads the commit `<ref>` names in the current directory's repository through remote sync, read-only, on a branch `<command>` cannot repoint. A shallow clone works. Without `--content`, Metabase starts empty.
- `--content file:<path>` loads the directory as it is on disk, uncommitted edits included. Inside a git work tree, that is every tracked file still on disk and every untracked file git does not ignore; elsewhere, every file a `.gitignore` does not exclude. The snapshot is committed in the run's own repository: the person's repository, index and working tree are only read.
- `--db <name>=<reference>` connects a postgres database named `<name>`, and is repeatable. The reference names where the connection URL is kept, never the URL itself: `env:<VAR>` (a variable in `mb-env`'s environment, as CI secrets are; not an `MB_` one), `op://<vault>/<item>/<field>` (read with the 1Password CLI, `op read`) or `keychain:<service>/<account>` (the macOS Keychain through `security`, or the Secret Service through `secret-tool`, with `service` and `account` attributes). A literal URL exits 2. `sslmode` in the URL sets Metabase's SSL settings, `prefer` when absent, as libpq has it; other query parameters go to the driver, and a `password` or `sslpassword` among them is masked too. Each database is connected and synced before the content loads, so content finds it by name. The URL and its password are masked in everything `mb-env` prints, Metabase's log tail included.
- Before setup and before any credential leaves `mb-env`, the server on the port must report the random instance id `mb-env` gave its JVM on stdin (`analytics-uuid`, which Metabase's API cannot change). Any other listener fails the run with exit 5.
- Metabase may connect to databases on any network, this machine included (`MB_WAREHOUSE_ALLOWED_NETWORKS=allow-all`), which a license with `hosting` would otherwise refuse.
- `--boot-timeout` takes a time such as `90s`, `5m` or `1h` (default `5m`).
- Requirements: Java (`$JAVA_HOME/bin/java`, else `java` on `PATH`, which may be a version manager's shim), an Enterprise jar, git, and, with `--content`, a license token with `remote_sync` in `MB_PREMIUM_EMBEDDING_TOKEN`. A staging token also needs `MB_RUN_MODE=dev`, which opens `/api/testing` without sign-in on loopback; `mb-env` passes `MB_RUN_MODE` and `METASTORE_DEV_SERVER_URL` on to Metabase and warns about a run mode other than `prod`.
- Even after `kill -9` of `mb-env`, a lifeline stops Metabase and deletes its folder.
- `<command>` gets an admin API key. A hostile command can point a connected database at a host of its own, and Metabase then sends that host the stored password. Run as `<command>` only what you would trust with the database's credentials.
- macOS and Linux only.

## Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `<command>` exited 0                                                                                                                                                                                                                                                                                          |
| 1    | An unclassified failure                                                                                                                                                                                                                                                                                       |
| 2    | A bad flag, a `--db` that is not a secret reference, or a command with no `run` before `--`                                                                                                                                                                                                                   |
| 3    | No Java or a `java` that does not run, a missing jar, a SHA-256 mismatch, a ref that names no commit, a `file:` path that is no directory, a failed copy into the run's repository, no `<command>` on `PATH`, no license token for `--content`, or a `--db` reference that does not resolve to a postgres URL |
| 5    | Metabase exited before it was healthy, missed `--boot-timeout`, failed the port proof, or exited during setup, the import or `<command>`                                                                                                                                                                      |
| 6    | Setup or the API key failed, or a database did not connect or sync                                                                                                                                                                                                                                            |
| 7    | The settings read back wrong, or the import failed or loaded another commit                                                                                                                                                                                                                                   |
| 10   | `<command>` exited non-zero, died from a signal, or could not start                                                                                                                                                                                                                                           |
| 130  | Interrupted, however `<command>` then ended                                                                                                                                                                                                                                                                   |

`mb-env` does not pass `<command>`'s own exit code through: a command that exits 5 would read as a failed boot.
