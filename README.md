# metabase-cli

The source of `mb`, the command-line client for Metabase.

To install the CLI:

```sh
npm install -g @metabase/cli
```

To log in and use it, read the [Metabase CLI docs](https://www.metabase.com/docs/latest/installation-and-operation/metabase-cli) and the [command reference](https://www.metabase.com/docs/latest/cli/start).

The docs in this repo are for people who work on developing the CLI.

## Packages

A bun workspace of three packages, each published to npm:

| Folder            | Package            | What it is                                                                                                                            |
| ----------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/client` | `@metabase/client` | The Metabase API client that the CLI is built on. Its [README](packages/client/README.md) is its reference.                           |
| `packages/cli`    | `@metabase/cli`    | The `mb` binary.                                                                                                                      |
| `packages/env`    | `@metabase/env`    | `mb-env`, which boots a throwaway local Metabase to run `mb` against. Its [README](packages/env/README.md) has every option it takes. |

## Set up

Install [bun](https://bun.sh) and [uv](https://docs.astral.sh/uv/), whose `uvx` runs the skill lint in `bun run check`. The e2e tier also needs Docker. Then build:

```sh
bun install
bun run build
node packages/cli/dist/cli.mjs --help
```

`bin/mb-dev` runs the CLI from source, with no build. It keeps its profiles in `.dev-state/` and stays out of the OS keychain, so a dev run never touches your real logins:

```sh
bin/mb-dev --help
bin/mb-dev auth login --url http://localhost:3000
```

## Check a change

```sh
bun run check          # the full gate: typecheck, lint, format check, unit tests, skill lint
bun run check:fix      # apply the lint and format fixes
bun run test           # unit tests
bun run typecheck
bun run lint
```

A change isn't done until `bun run check` passes.

## Run the e2e tests

The e2e tier drives the built binary against a real Metabase in docker compose. Run it for a change to what a command does:

```sh
bun run build
bun run e2e:up
bun run e2e:bootstrap
bun run test:e2e
```

`bun run e2e:down` wipes the stack's volumes, and is the routine way back to a known-good stack. The app database lives in a docker volume, while `bun run e2e:bootstrap` writes its record of the seed into the working tree. A fresh worktree or a `git clean -x` therefore leaves a seeded server that the bootstrap can't recognise: it refuses to seed that server again, and names this command.

`bun run e2e:matrix` runs the suite across the supported versions and editions of Metabase.

## Work on a skill

`mb skills` reads the skills in `packages/cli/skills` and `packages/cli/skill-data`. To read them from another folder, such as a skill you're drafting or a test's fixtures, set `MB_SKILLS_DIR`:

```sh
MB_SKILLS_DIR=/path/to/skills bin/mb-dev skills list --unfiltered
```

## Change the docs

The help text is the docs. `bun run docs` writes the command reference to `packages/cli/dist/docs` from the commands' help text and from the guides in `packages/cli/guides/`, and `bun run build` does too. The pages ship in the `@metabase/cli` npm package, and the Metabase docs site copies them from the latest release.

To change a page, change the help text or the guide that it comes from. [`write-docs`](.claude/skills/write-docs/SKILL.md) says where a sentence goes, what it can hold, and how to check it, for people and agents alike.

## Further reading

- The [Metabase CLI docs](https://www.metabase.com/docs/latest/installation-and-operation/metabase-cli) explain how to install and use the CLI.
- [`docs/architecture.md`](docs/architecture.md) explains how the repo is laid out and why.
- [`CLAUDE.md`](CLAUDE.md) holds the rules that every change follows.
