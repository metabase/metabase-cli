import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "worktree",
  description: "Manage remote-sync worktrees, copies of the synced content each on its own branch",
  skills: [{ skill: "git-sync", purpose: "working on a branch in a worktree" }],
  subCommands: {
    list: () => import("./list").then((mod) => mod.default),
    get: () => import("./get").then((mod) => mod.default),
    create: () => import("./create").then((mod) => mod.default),
    delete: () => import("./delete").then((mod) => mod.default),
    checkout: () => import("./checkout").then((mod) => mod.default),
  },
});
