import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "serialization",
  description: "Check and tidy the YAML files of serialized content",
  skills: [{ skill: "serialization", purpose: "which files to send, lint vs normalize" }],
  subCommands: {
    lint: () => import("./lint").then((mod) => mod.default),
    normalize: () => import("./normalize").then((mod) => mod.default),
    import: () => import("./import").then((mod) => mod.default),
  },
});
