import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "alert",
  description: "Manage alerts (scheduled card delivery on a condition)",
  details:
    "An alert watches one card and fires when its send condition holds. To deliver a dashboard on a schedule, use `mb subscription`. The two have different schedules, channels and recipients, so never reuse one's body for the other.",
  docs: "Metabase keeps its internal system-event notifications in the same API as question alerts, with ids alongside theirs. Sending one would fire an internal Metabase email, which is why the commands that take an alert id accept a card alert's only.",
  skills: [
    {
      skill: "notification",
      purpose: "send conditions, cron schedules, handlers and recipients, testing a send",
    },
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
