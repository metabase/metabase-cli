import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "ci",
  description: "Check a branch, or the whole instance, the way CI does",
  subCommands: {
    run: () => import("./run").then((mod) => mod.default),
  },
});
