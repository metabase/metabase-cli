import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";
import { ENTITY_REF_FORM, ROOT_REF_FORM, TEST_REF_FORM } from "./ref-forms";

export default defineCommandGroup({
  name: "test",
  description: "Manage data tests that check an entity's query",
  details: `\`--id\` names the entity under test for \`list\` and \`create\`, as ${ENTITY_REF_FORM}, the test for \`get\`, \`update\`, \`delete\`, \`run\` and \`runs\`, as ${TEST_REF_FORM}, and the entity a \`coverage\` report starts from, as ${ROOT_REF_FORM}. \`<type>\` is transform, card, segment, measure or action, and for \`coverage\` any type \`mb dependency graph\` takes. \`create\` returns the test's numeric \`id\`; write it as \`<type>-test:<id>\` for the other commands. No \`mb test\` command takes a test id as a positional argument; \`get-run\` takes a run id, not a test id, as one. The commands of an entity under test take its id only as a positional argument, never through \`--id\`: \`mb transform get 5\`, \`mb card get 12\`, \`mb segment get 3\`. \`runs\`, \`get-run\` and \`coverage\` need ${featureMention("dataTestRuns")}. A bare \`list\` leaves out a type the server is too old to test, and fails on a server that cannot test transforms.`,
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
    coverage: () => import("./coverage").then((mod) => mod.default),
  },
});
