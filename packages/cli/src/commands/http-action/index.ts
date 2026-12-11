import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "http-action",
  description: "Write and test Metabase HTTP actions",
  skills: [{ skill: "http-action", purpose: "define HTTP actions and test them" }],
  subCommands: {
    definition: () => import("./definition").then((mod) => mod.default),
    generate: () => import("./generate").then((mod) => mod.default),
    test: () => import("./test").then((mod) => mod.default),
  },
});
