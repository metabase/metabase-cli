import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "auth",
  description: "Authenticate against a Metabase instance",
  defaultCommand: "login",
  docs: [
    "Each profile has its own credential. The default profile is `$MB_PROFILE`, or `default` when it's unset; `--profile <name>` (`-p`) picks another for any command. A probe reads the current user and the server's properties: `login` probes before it saves, `list` probes every profile again, and `status` reads only the cached probe.",
    "## Where profiles are stored",
    "Each profile's URL, auth method and last probe go in `profiles.json` (mode `0600`) in `$XDG_CONFIG_HOME/metabase-cli` (`~/.config/metabase-cli` by default), or `%APPDATA%\\metabase-cli` on Windows. Secrets (an API key, or OAuth tokens) go in the OS keychain when there is one, and in the same file when there isn't.",
    "## A probe checks the credential and caches the server",
    "Other commands use the cached probe too, and probe again before a check that an old answer could get wrong. A successful probe replaces the cached one and clears `lastFailure`. A failed probe records `lastFailure` and leaves the cached probe, the URL and the credential as they were. Saving a credential, by a login or a token refresh, also clears `lastFailure`.",
    "The text output of [`mb auth login`](#mb-auth-login) and [`mb auth status`](#mb-auth-status) shows the probed user, and all three commands show the role (`Admin` or `User`) and the Metabase version. The text output of `status` and [`mb auth list`](#mb-auth-list) also shows the skew, which `login` gives only as JSON. `--json` adds `edition`, `tokenFeatures`, `knownRange` (the Metabase majors this CLI knows) and the `features` map that an explained refusal names. The skew is one of:",
    "| `skew` | Shown as |\n| --- | --- |\n| `supported` | supported |\n| `older-than-known` | older than this CLI supports (vN min) |\n| `newer-than-known` | newer than this CLI knows (vN max) |\n| `development` | development build (newer than every release) |",
  ].join("\n\n"),
  skills: [{ skill: "core", purpose: "authentication and named profiles" }],
  subCommands: {
    login: () => import("./login").then((m) => m.default),
    status: () => import("./status").then((m) => m.default),
    list: () => import("./list").then((m) => m.default),
    logout: () => import("./logout").then((m) => m.default),
  },
});
