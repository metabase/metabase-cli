import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "serialization",
  description: "Check and convert the YAML files of serialized Metabase content",
  skills: [{ skill: "serialization", purpose: "which files to send, lint vs normalize" }],
  subCommands: {
    lint: () => import("./lint").then((mod) => mod.default),
    normalize: () => import("./normalize").then((mod) => mod.default),
  },
});
