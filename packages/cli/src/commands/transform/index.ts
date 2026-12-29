import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "transform",
  description: "Manage transforms",
  skills: [
    { skill: "transform", purpose: "body shape, run-with-wait, iterate" },
    { skill: "data-test", purpose: "make sure a transform is right: write and run its tests" },
    { skill: "mbql", purpose: "MBQL source.query bodies" },
  ],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    dependencies: () => import("./dependencies").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    update: () => import("./update").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
    "delete-table": () => import("./delete-table").then((mod) => mod.default),
    run: () => import("./run").then((mod) => mod.default),
    cancel: () => import("./cancel").then((mod) => mod.default),
    "get-run": () => import("./get-run").then((mod) => mod.default),
    runs: () => import("./runs").then((mod) => mod.default),
  },
});
