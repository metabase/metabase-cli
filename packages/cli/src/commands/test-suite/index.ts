import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "test-suite",
  description: "Manage test suites — named sets of data tests run together",
  details: [
    '`--id` is the suite\'s numeric id, from `mb test-suite list`. A member names its test by `test_type` and `test_id`, the two parts of the `<type>-test:<id>` that `mb test` takes: transform-test:7 is `{"test_type":"transform","test_id":7}`. A member can name its test by `test_type` and `test_entity_id` instead.',
    `Test suites need ${featureMention("testSuites")}.`,
  ].join(" "),
  skills: [
    { skill: "data-test", purpose: "build and run test suites, and write the tests they run" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
    run: () => import("./run").then((mod) => mod.default),
    runs: () => import("./runs").then((mod) => mod.default),
  },
});
