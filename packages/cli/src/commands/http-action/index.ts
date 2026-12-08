import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "http-action",
  description: "Write and test Metabase HTTP actions",
  skills: [{ skill: "http-action", purpose: "write an HTTP action file and test it" }],
  subCommands: {
    generate: () => import("./generate").then((mod) => mod.default),
    test: () => import("./test").then((mod) => mod.default),
  },
});
