import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "http-action",
  description: "Test Metabase HTTP actions",
  skills: [{ skill: "http-action", purpose: "write an HTTP action file and test it" }],
  subCommands: {
    test: () => import("./test").then((mod) => mod.default),
  },
});
