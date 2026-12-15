import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "test-fixture",
  description: "Manage test fixtures — saved rows that data tests read as an input",
  details: [
    '`--id` is the fixture\'s numeric id, from `mb test-fixture list`. A test names a fixture by its `entity_id` instead: an input `{ "table": { "name": "orders" }, "format": "fixture", "fixture_id": "<entity_id>" }` reads the fixture\'s rows as that table, as if the rows were written in the input. The fixture names no table, so one fixture can stand in for different tables in different tests.',
    `Test fixtures need ${featureMention("dataTestFixtures")}.`,
  ].join(" "),
  skills: [{ skill: "data-test", purpose: "share input rows between data tests" }],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
  },
});
