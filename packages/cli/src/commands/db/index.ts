import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "db",
  description: "Inspect and sync databases; turn data actions on or off",
  alias: "database",
  details: [
    "To explore a database, start with `mb db get <db-id> --include tables`, the compact table map. Pick the relevant tables, then fetch their fields one table at a time with `mb table fields <table-id>`. When the answer outgrows the `--max-bytes` cap, the error names the narrower command to run.",
    "On a warehouse with hundreds of tables, go by schema (`mb db schemas <db-id>`, then `mb db schema-tables <db-id> <schema>`), or find tables by name with `mb search <term> --models table --db-id <db-id> --limit 10`.",
  ].join("\n\n"),
  skills: [{ skill: "data-workflow", purpose: "model a raw database into clean tables" }],
  subCommands: {
    list: () => import("./list").then((m) => m.default),
    get: () => import("./get").then((m) => m.default),
    schemas: () => import("./schemas").then((m) => m.default),
    "schema-tables": () => import("./schema-tables").then((m) => m.default),
    "sync-schema": () => import("./sync-schema").then((m) => m.default),
    "rescan-values": () => import("./rescan-values").then((m) => m.default),
    "set-data-actions": () => import("./set-data-actions").then((m) => m.default),
  },
});
