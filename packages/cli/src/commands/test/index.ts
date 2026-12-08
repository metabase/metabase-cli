import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "test",
  description: "Manage data tests — fixtures and expectations that check an entity's query",
  details:
    "`--id` names the entity under test as `<type>:<id>` for `list` and `create`, such as transform:5, and the test as `<type>-test:<id>` for `get`, `update`, `delete`, `run` and `runs`, such as transform-test:7. `<type>` is transform, card, segment, measure or action, and `create` returns the test's bare `id`. `get-run` takes a run id as a positional argument. Test verbs take no positional test id, while entity verbs such as `mb transform get 5`, `mb card get 12`, `mb segment get 3` and `mb table get 8` take the id only as a positional argument. `runs` and `get-run` need Metabase 66 or newer. A bare `list` leaves out the types the server cannot test.",
  skills: [
    {
      skill: "data-test",
      purpose: "test a transform, question, model, metric, segment, measure or action",
    },
    { skill: "data-test-plan", purpose: "plan what a test should check" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
    run: () => import("./run").then((mod) => mod.default),
    runs: () => import("./runs").then((mod) => mod.default),
    "get-run": () => import("./get-run").then((mod) => mod.default),
  },
});
