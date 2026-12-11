import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "http-service",
  description:
    "List the services HTTP actions call, write their files, and set, rename, unset and delete their secrets and variables",
  skills: [
    { skill: "http-action", purpose: "the services, and setting their values with the user" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    generate: () => import("./generate").then((mod) => mod.default),
    "generate-schema": () => import("./generate-schema").then((mod) => mod.default),
    values: () => import("./values").then((mod) => mod.default),
    "set-value": () => import("./set-value").then((mod) => mod.default),
    "rename-value": () => import("./rename-value").then((mod) => mod.default),
    "unset-value": () => import("./unset-value").then((mod) => mod.default),
    "delete-value": () => import("./delete-value").then((mod) => mod.default),
  },
});
