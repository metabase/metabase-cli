import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "setting",
  description: "Inspect and update Metabase settings",
  details:
    "`mb setting get` and `mb setting set` work on one key, and the server judges each call by that setting's own access rules.",
  skills: [{ skill: "core", purpose: "setting get/set JSON value quoting" }],
  subCommands: {
    list: () => import("./list").then((m) => m.default),
    get: () => import("./get").then((m) => m.default),
    set: () => import("./set").then((m) => m.default),
  },
});
