import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "timeline-event",
  description: "Manage timeline events; list with `mb timeline events`",
  details:
    "Events belong to a timeline, and there's no `mb timeline-event list`: list them with `mb timeline events <timeline-id>`. `mb timeline --help` says which charts draw them.",
  subCommands: {
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
  },
});
