# metabase-cli

The source of `mb`, the command-line client for Metabase.

```sh
npm install -g @metabase/cli
```

To use the CLI, read the [Metabase CLI docs](https://www.metabase.com/docs/latest/installation-and-operation/metabase-cli) and the [command reference](https://www.metabase.com/docs/latest/cli/start). The rest of this page is for people who work on it.

## Packages

- [`packages/client`](packages/client/README.md): `@metabase/client`, the Metabase API client that the CLI is built on.
- [`packages/data-app`](packages/data-app/README.md): `@metabase/data-app`, the logic that works on a data app's files.
- `packages/cli`: `@metabase/cli`, the `mb` binary.
- [`packages/env`](packages/env/README.md): `@metabase/env`, whose `mb-env` boots a throwaway local Metabase.

## Set up

Install [Node.js](https://nodejs.org) (a version that `engines` in [`package.json`](package.json) allows), [bun](https://bun.sh), and [uv](https://docs.astral.sh/uv/), which runs the skill lint. The e2e tests also need Docker. Then:

```sh
bun install
bin/mb-dev --help
```

`bin/mb-dev` runs the CLI from source. It keeps its profiles in `.dev-state/` and out of the OS keychain, so it never touches your real logins.

## Check a change

```sh
bun run check          # the full gate: typecheck, lint, format check, unit tests, skill lint
bun run check:fix      # apply the lint and format fixes
```

A change isn't done until `bun run check` passes. A change to what a command does also needs the e2e tests, which drive the built binary against a real Metabase:

```sh
bun run build
bun run e2e:up
bun run e2e:bootstrap
bun run test:e2e
bun run e2e:down       # wipe the stack, also when the bootstrap refuses to seed it
```

`bun run e2e:matrix` runs them across the supported versions and editions of Metabase.

## Change the docs

The command reference is generated from the commands' help text and the guides in `packages/cli/guides/`, so change those. `bun run docs` writes the pages to `packages/cli/dist/docs`, and [`write-docs`](.claude/skills/write-docs/SKILL.md) has the rules. The docs site copies the pages from the latest release.

To try skills from another folder, set `MB_SKILLS_DIR`.

## Further reading

- [`docs/architecture.md`](docs/architecture.md) explains how the repo is laid out and why.
- [`CLAUDE.md`](CLAUDE.md) holds the rules that every change follows.
