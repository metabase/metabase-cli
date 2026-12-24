import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "serialization",
  description: "Check, tidy and convert serialized content",
  skills: [
    { skill: "serialization", purpose: "which files to send, lint vs normalize, test" },
    { skill: "data-test", purpose: "write the tests that `test` runs" },
  ],
  subCommands: {
    lint: () => import("./lint").then((mod) => mod.default),
    normalize: () => import("./normalize").then((mod) => mod.default),
    "external-query": () => import("./external-query").then((mod) => mod.default),
    "instance-query": () => import("./instance-query").then((mod) => mod.default),
    import: () => import("./import").then((mod) => mod.default),
    test: () => import("./test").then((mod) => mod.default),
  },
});
