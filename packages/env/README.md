# @metabase/env

`mb-env` boots a throwaway local Enterprise Metabase, loads one commit of a content repository into it, runs one command against it, and stops it when the command exits.

```sh
mb-env run --jar ./metabase.jar --sha256 <hex> --content git:HEAD -- mb transform list --json
```

- `<command>` runs with `MB_URL` and `MB_API_KEY` set to the throwaway Metabase, so every `mb` call it makes reaches that Metabase, even `mb -p prod`. `MB_PREMIUM_EMBEDDING_TOKEN`, `OP_SERVICE_ACCOUNT_TOKEN`, `METASTORE_DEV_SERVER_URL`, `MB_WORKTREE_ID` and `METABASE_WORKTREE_ID` are removed from its environment. If `mb` is on `PATH`, `mb-env` logs the run's own profile out at the end, in case `<command>` logged in.
- `--content git:<ref>` loads the commit `<ref>` names in the current directory's repository through remote sync, read-only, on a branch `<command>` cannot repoint. A shallow clone works. Without `--content`, Metabase starts empty.
- `--boot-timeout` takes a time such as `90s`, `5m` or `1h` (default `5m`).
- Requirements: Java (`$JAVA_HOME/bin/java`, else `java` on `PATH`, which may be a version manager's shim), an Enterprise jar, git, and, with `--content`, a license token with `remote_sync` in `MB_PREMIUM_EMBEDDING_TOKEN`. A staging token also needs `MB_RUN_MODE=dev`, which opens `/api/testing` without sign-in on loopback; `mb-env` passes `MB_RUN_MODE` and `METASTORE_DEV_SERVER_URL` on to Metabase and warns about a run mode other than `prod`.
- `<command>` shares `mb-env`'s stdin, stdout and stderr, in a process group and session of its own, so it has no controlling terminal: a program that opens `/dev/tty` itself, such as a password prompt, cannot. An interrupt (Ctrl-C, SIGTERM, SIGHUP) reaches it through `mb-env`: SIGTERM to its whole process group, then SIGKILL 10 s later to whatever is left, then `mb-env` stops Metabase and deletes its folder. A second interrupt ends `mb-env` at once.
- Even after `kill -9` of `mb-env`, a lifeline stops Metabase and deletes its folder.
- macOS and Linux only.

## Exit codes

| Code | Meaning                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `<command>` exited 0                                                                                                                                                                                         |
| 1    | An unclassified failure                                                                                                                                                                                      |
| 2    | A bad flag, or a command with no `run` before `--`                                                                                                                                                           |
| 3    | No Java or a `java` that does not run, a missing jar, a SHA-256 mismatch, a ref that names no commit, a failed copy into the run's repository, no `<command>` on `PATH`, or no license token for `--content` |
| 5    | Metabase exited before it was healthy, missed `--boot-timeout`, or exited during setup, the import or `<command>`                                                                                            |
| 6    | Setup or the API key failed                                                                                                                                                                                  |
| 7    | The settings read back wrong, or the import failed or loaded another commit                                                                                                                                  |
| 10   | `<command>` exited non-zero, died from a signal, or could not start                                                                                                                                          |
| 130  | Interrupted, however `<command>` then ended                                                                                                                                                                  |

`mb-env` does not pass `<command>`'s own exit code through: a command that exits 5 would read as a failed boot.
