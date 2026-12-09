import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "http-service",
  description: "List the services HTTP actions call, and set their secrets and variables",
  skills: [
    { skill: "http-action", purpose: "the services, and setting their values with the user" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    values: () => import("./values").then((mod) => mod.default),
    "set-value": () => import("./set-value").then((mod) => mod.default),
  },
});
