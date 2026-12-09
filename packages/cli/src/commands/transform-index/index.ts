import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "transform-index",
  description: "Inspect the indexes on a transform's output table",
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
  },
});
