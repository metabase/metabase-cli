import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "alert",
  description: "Manage Metabase question alerts (scheduled card delivery on a send condition)",
  docs: "Metabase keeps its internal system-event notifications in the same API as question alerts, with ids alongside theirs. Sending one would fire an internal Metabase email, which is why the commands that take an alert id accept a card alert's only.",
  skills: [
    {
      skill: "notification",
      purpose: "send conditions, cron schedules, handlers and recipients, testing a send",
    },
    { skill: "core", purpose: "the card an alert watches and how to find its id" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    send: () => import("./send").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
  },
});
