import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "subscription",
  description: "Manage subscriptions (scheduled dashboard delivery)",
  details:
    "A subscription delivers one dashboard on a schedule. To watch one card and send when a condition holds, use `mb alert`. The two have different schedules, channels and recipients, so never reuse one's body for the other.",
  skills: [
    {
      skill: "notification",
      purpose: "channel schedules, recipients, skip_if_empty, per-subscription filter values",
    },
    { skill: "dashboard", purpose: "the dashboard and dashcards a subscription delivers" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    archive: () => import("./archive").then((mod) => mod.default),
  },
});
