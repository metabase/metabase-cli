# @metabase/env

`mb-env` boots a throwaway local Enterprise Metabase, loads one commit of a content repository into it, runs one command against it, and stops it when the command exits.

```sh
mb-env run --jar ./metabase.jar --sha256 <hex> --content git:HEAD -- mb transform list --json
```

- `<command>` runs with `MB_URL` and `MB_API_KEY` set to the throwaway Metabase, so every `mb` call it makes reaches that Metabase. `MB_PREMIUM_EMBEDDING_TOKEN`, `OP_SERVICE_ACCOUNT_TOKEN` and `MB_WORKTREE_ID` are removed from its environment.
- `--content git:<ref>` loads the commit `<ref>` names in the current directory's repository through remote sync. Without it, Metabase starts empty.
- `--boot-timeout` takes a time such as `90s` or `5m` (default `5m`).
- Requirements: Java (`$JAVA_HOME/bin/java`, else `java` on `PATH`), an Enterprise jar, and, with `--content`, a license token with `remote_sync` in `MB_PREMIUM_EMBEDDING_TOKEN`. A staging token also needs `MB_RUN_MODE=dev`; `mb-env` passes `MB_RUN_MODE` and `METASTORE_DEV_SERVER_URL` on to Metabase.
- macOS and Linux only.

## Exit codes

| Code | Meaning                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| 0    | `<command>` exited 0                                                                                        |
| 1    | An unclassified failure                                                                                     |
| 2    | A bad flag                                                                                                  |
| 3    | No Java, a missing jar, a SHA-256 mismatch, a ref that names no commit, or no license token for `--content` |
| 5    | Metabase exited before it was healthy, missed `--boot-timeout`, or exited while `<command>` ran             |
| 6    | Setup or the API key failed                                                                                 |
| 7    | The settings read back wrong, or the import failed                                                          |
| 10   | `<command>` exited non-zero or died from a signal                                                           |
| 130  | Interrupted                                                                                                 |

`mb-env` does not pass `<command>`'s own exit code through: a command that exits 5 would read as a failed boot.
