import { defineCommand } from "citty";
import type { CommandDef } from "citty";

import packageJson from "../package.json" with { type: "json" };

import { setMetabaseAugment } from "./runtime/command-augment";

const SUB_COMMANDS = {
  auth: () => import("./commands/auth").then((mod) => mod.default),
  db: () => import("./commands/db").then((mod) => mod.default),
  table: () => import("./commands/table").then((mod) => mod.default),
  field: () => import("./commands/field").then((mod) => mod.default),
  upload: () => import("./commands/upload").then((mod) => mod.default),
  "content-translation": () => import("./commands/content-translation").then((mod) => mod.default),
  card: () => import("./commands/card").then((mod) => mod.default),
  dashboard: () => import("./commands/dashboard").then((mod) => mod.default),
  subscription: () => import("./commands/subscription").then((mod) => mod.default),
  "data-action": () => import("./commands/data-action").then((mod) => mod.default),
  "data-app": () => import("./commands/data-app").then((mod) => mod.default),
  "api-key": () => import("./commands/api-key").then((mod) => mod.default),
  alert: () => import("./commands/alert").then((mod) => mod.default),
  collection: () => import("./commands/collection").then((mod) => mod.default),
  library: () => import("./commands/library").then((mod) => mod.default),
  document: () => import("./commands/document").then((mod) => mod.default),
  glossary: () => import("./commands/glossary").then((mod) => mod.default),
  group: () => import("./commands/user-group").then((mod) => mod.default),
  transform: () => import("./commands/transform").then((mod) => mod.default),
  "transform-index": () => import("./commands/transform-index").then((mod) => mod.default),
  "transform-job": () => import("./commands/transform-job").then((mod) => mod.default),
  "transform-tag": () => import("./commands/transform-tag").then((mod) => mod.default),
  test: () => import("./commands/test").then((mod) => mod.default),
  "test-suite": () => import("./commands/test-suite").then((mod) => mod.default),
  ci: () => import("./commands/ci").then((mod) => mod.default),
  lint: () => import("./commands/lint").then((mod) => mod.default),
  setting: () => import("./commands/setting").then((mod) => mod.default),
  search: () => import("./commands/search").then((mod) => mod.default),
  "git-sync": () => import("./commands/git-sync").then((mod) => mod.default),
  workspace: () => import("./commands/workspace").then((mod) => mod.default),
  worktree: () => import("./commands/worktree").then((mod) => mod.default),
  setup: () => import("./commands/setup").then((mod) => mod.default),
  snippet: () => import("./commands/snippet").then((mod) => mod.default),
  segment: () => import("./commands/segment").then((mod) => mod.default),
  measure: () => import("./commands/measure").then((mod) => mod.default),
  dependency: () => import("./commands/dependency").then((mod) => mod.default),
  timeline: () => import("./commands/timeline").then((mod) => mod.default),
  "timeline-event": () => import("./commands/timeline-event").then((mod) => mod.default),
  eid: () => import("./commands/eid").then((mod) => mod.default),
  query: () => import("./commands/query").then((mod) => mod.default),
  schema: () => import("./commands/schema").then((mod) => mod.default),
  uuid: () => import("./commands/uuid").then((mod) => mod.default),
  "nano-id": () => import("./commands/nano-id").then((mod) => mod.default),
  upgrade: () => import("./commands/upgrade").then((mod) => mod.default),
  skills: () => import("./commands/skills").then((mod) => mod.default),
};

type CommandName = keyof typeof SUB_COMMANDS;

interface RootCommandGroup {
  title: string;
  commands: readonly CommandName[];
}

const COMMAND_GROUPS: readonly RootCommandGroup[] = [
  { title: "Getting started", commands: ["auth", "setup", "skills"] },
  {
    title: "Content",
    commands: [
      "search",
      "query",
      "card",
      "dashboard",
      "document",
      "collection",
      "snippet",
      "timeline",
      "timeline-event",
      "alert",
      "subscription",
    ],
  },
  { title: "Data apps", commands: ["data-app", "data-action"] },
  {
    title: "Data model",
    commands: [
      "db",
      "table",
      "field",
      "segment",
      "measure",
      "glossary",
      "library",
      "dependency",
      "upload",
    ],
  },
  {
    title: "Transforms",
    commands: [
      "transform",
      "transform-job",
      "transform-tag",
      "test",
      "test-suite",
      "transform-index",
    ],
  },
  { title: "Sync and CI", commands: ["git-sync", "worktree", "ci", "lint"] },
  {
    title: "Admin",
    commands: ["setting", "group", "api-key", "workspace", "content-translation"],
  },
  { title: "Utilities", commands: ["schema", "eid", "uuid", "nano-id", "upgrade"] },
];

const main: CommandDef = defineCommand({
  meta: {
    name: "mb",
    version: packageJson.version,
    description: packageJson.description,
  },
  subCommands: SUB_COMMANDS,
});

setMetabaseAugment(main, {
  examples: [],
  details:
    "When its output is not a terminal, `mb skills get` prints JSON, with each skill's markdown in an escaped string. To read a skill as markdown, add --format text: `mb skills get core --format text`.",
  docs: null,
  skills: [
    { skill: "core", purpose: "auth, conventions, and per-resource footguns" },
    {
      skill: "data-workflow",
      purpose: "guided end-to-end: raw data → clean tables → metrics → answers → dashboards",
    },
  ],
  commandGroups: COMMAND_GROUPS,
  input: null,
  outputSchema: null,
  requires: null,
});

export default main;
