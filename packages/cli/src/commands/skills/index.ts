import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "skills",
  description: "Read bundled skills; consult the matching one first",
  defaultCommand: "list",
  details:
    "Always consult the matching skill before acting on a task: the skills are the source of truth for every workflow.",
  docs: [
    "Skills are served from the installed CLI, so they match the binary. `skills list` and `skills get` filter against the profile's cached server probe, with no request: a skill the server can't use is left out and listed in the JSON envelope's `unavailable` array as `{ name, failure }`, and a passage it can't use is removed. Without a cached probe, nothing is filtered and `unavailable` is `null`. `--unfiltered` skips the filter. A skill folder that can't be read as written also exits 2: an `MB_SKILLS_DIR` that isn't a directory, an unknown feature in `requires`, or an unbalanced section marker. An unexpected I/O failure exits 1.",
    "The CLI ships agent skills that document `mb` itself, in the layout Claude Code and `npx skills add` read. `mb skills list` names them.",
    "## Skills follow the server's features",
    "A skill describes the newest Metabase. Its frontmatter can list the features it needs (`requires: [transforms, …]`, names from the client's feature table), and a passage can sit between `<!-- requires: <feature>, … -->` and `<!-- /requires -->` markers, each on its own line.",
    "An unavailable skill's `failure` has the shape of a refused command's `error.detail`, which the command prints when `MB_VERBOSE=1` is set; text mode reports it on stderr. A passage the server can use keeps its text and loses its markers. Without a cached probe, the markers print as written, and text mode says why on stderr (no such profile, a profile never probed, or no probe for the URL `MB_URL` points at).",
    "An unknown feature name, an unbalanced marker pair, or a marker between table rows is an error whenever the text that holds it is read, with or without a server to filter against, so a typo fails instead of hiding a skill. A marker inside a fenced code block is plain text.",
  ].join("\n\n"),
  subCommands: {
    list: () => import("./list").then((m) => m.default),
    get: () => import("./get").then((m) => m.default),
    path: () => import("./path").then((m) => m.default),
  },
});
