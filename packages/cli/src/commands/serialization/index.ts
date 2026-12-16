import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "serialization",
  description: "Check and convert the YAML files of serialized Metabase content",
  subCommands: {
    lint: () => import("./lint").then((mod) => mod.default),
    import: () => import("./import").then((mod) => mod.default),
    normalize: () => import("./normalize").then((mod) => mod.default),
    "external-query": () => import("./external-query").then((mod) => mod.default),
    "instance-query": () => import("./instance-query").then((mod) => mod.default),
  },
});
