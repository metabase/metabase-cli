# CLAUDE.md

`@metabase/env` ships `mb-env`: `mb-env run` boots a throwaway Enterprise Metabase from a local jar, loads one content commit through remote sync, runs a command against it with `MB_URL` and `MB_API_KEY`, then stops it and deletes its folder. The root CLAUDE.md's type, code and test rules apply here too. On top of them:

- The package stands alone. It imports `@metabase/client` through its root entry only, and nothing from `packages/cli` or any other package's internals. It reaches `mb` only through `mb`'s CLI. `src/architecture.test.ts` enforces this.
- `child_process` only in `src/runtime/`. `process.exit` and writes to stdout or stderr only in `src/mb-env.ts`.
- Every exit code comes from `EXIT_CODES` in `src/stage.ts`. A stage that fails throws `StageError` with that stage; `<command>`'s own code is never passed through.
- No secret reaches a command line, the JVM's environment, a file or the output. The JVM's secrets and its fixed settings go to it as system properties on stdin; its environment is built from scratch. `<command>` gets the caller's environment changed exactly as `childEnv` in `src/handoff.ts` says.
- The e2e lane (`e2e/`, vitest project `env-e2e`) runs Metabase as a plain JVM from a pinned jar with an H2 app database. No Docker.
