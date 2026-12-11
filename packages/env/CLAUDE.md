# CLAUDE.md

`@metabase/env` ships `mb-env`: `mb-env run` boots a throwaway Enterprise Metabase from a local jar, loads one content commit through remote sync, runs a command against it with `MB_URL` and `MB_API_KEY`, then stops it and deletes its folder. The root CLAUDE.md's type, code and test rules apply here too. On top of them:

- The package stands alone. It imports `@metabase/client` through its root entry only, and nothing from `packages/cli` or any other package's internals. It reaches `mb` only through `mb`'s CLI. `src/architecture.test.ts` enforces this.
- `child_process` only in `src/runtime/`. `process.exit` and writes to stdout or stderr only in `src/mb-env.ts`.
- Every exit code comes from `EXIT_CODES` in `src/stage.ts`. A stage that fails throws `StageError` with that stage; `<command>`'s own code is never passed through. An interrupt exits 130 however `<command>` ended.
- No secret reaches a command line, the JVM's environment, a file or the output. The JVM's secrets and its fixed remote sync settings go to it as system properties on stdin (`jvmProperties`); its environment is built from scratch (`jvmEnvironment`). `<command>` gets the caller's environment changed exactly as `childEnv` in `src/handoff.ts` says.
- The e2e lane (`e2e/`, vitest project `env-e2e`) runs Metabase as a plain JVM from a pinned jar with an H2 app database. No Docker. It runs `mb-env` on an allowlisted environment, passes the license token on unread, and compares a secret variable in `<command>`'s environment by its presence, never its value.
- A change to `mb-env`'s behaviour is done when `bun run check` passes and so does the lane: `bun run build && bun run --filter @metabase/env build`, then `bunx vitest run --project env-e2e` with `MB_ENV_E2E_JAR`, `MB_ENV_E2E_JAR_SHA256` and `MB_PREMIUM_EMBEDDING_TOKEN` set (plus `MB_RUN_MODE=dev` for a staging token).
