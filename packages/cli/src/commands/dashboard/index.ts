import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "dashboard",
  description: "Manage Metabase dashboards",
  details: [
    "A body with an unknown parameter `type` is refused before sending, and the error lists every allowed type. An edit replaces the whole `parameters` array: a parameter it leaves out is deleted. A parameter's `id` is any non-blank string unique within the dashboard, and each dashcard's `parameter_mappings[].parameter_id` must match one exactly.",
    '`create` and `update` read each card a positive dashcard `card_id` names before sending. If one doesn\'t exist, is archived, or can\'t be read, nothing is created or changed: stdout gets `{ "ok": false, "errors": [{ "path", "message" }] }`, one entry per such dashcard with a `path` like `/dashcards/3/card_id`, and the command exits 2. No flag skips the check.',
  ].join("\n\n"),
  docs: [
    "## Dashcards",
    "A dashboard groups cards (questions, models, metrics) into one layout. Each card on a dashboard is a dashcard: a placement with its own `id`, a position (`row`, `col`) and a size (`size_x`, `size_y`). Dashcards live in the dashboard's `dashcards` array.",
    "## Dashboard parameters (filters)",
    "A dashboard's `parameters` are its filter widgets, such as `string/=`, `string/contains`, `number/between`, `date/range`, `category`, `id` or `temporal-unit`. To read them, run `mb dashboard get <id> --fields parameters --json`. To change them, change that array and send all of it back with `mb dashboard update <id> --body '{\"parameters\":[…]}'`.",
    "A parameter's `id` needn't be random: its `slug` (`order_status`) is a good choice, and [mb uuid](uuid.md) makes an opaque one if you want it.",
  ].join("\n\n"),
  skills: [
    {
      skill: "dashboard",
      purpose: "wiring filters, linked filters, cross-filtering, click behavior, tabs",
    },
    { skill: "visualization", purpose: "dashcard display and visualization_settings" },
    { skill: "core", purpose: "the 24-column dashcard grid layout" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    cards: () => import("./cards").then((mod) => mod.default),
    "parameter-values": () => import("./parameter-values").then((mod) => mod.default),
    subscriptions: () => import("./subscriptions").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    "update-dashcard": () => import("./update-dashcard").then((mod) => mod.default),
    copy: () => import("./copy").then((mod) => mod.default),
    verify: () => import("./verify").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
  },
});
