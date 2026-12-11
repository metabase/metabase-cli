import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError, ValidationError } from "@metabase/client/errors";

import {
  findDefinitionFiles,
  findHttpActionFiles,
  folderCollectionId,
  loadDataAppHttpActionIds,
  loadDefinitionFiles,
  replaceHttpActionFiles,
} from "./http-action-files";
import { installDataAppVite } from "./temp-data-app-vite";

const GITHUB_DEFINITIONS = join(
  "collections",
  "data_actions",
  "github",
  "metabase.http-actions.ts",
);
const LINEAR_DEFINITIONS = join(
  "collections",
  "data_actions",
  "linear",
  "projects",
  "metabase.http-actions.ts",
);
const ROOT_DEFINITIONS = join("collections", "data_actions", "metabase.http-actions.ts");

const SERVICES = `export const github = { entityId: "VUzxi6MLcA1ZH8b6GLL8N" } as const;
`;

const GITHUB = `import { github } from "../../../services/metabase.services";

interface Owner {
  slug: "owner";
  type: "string";
}

const owner: Owner = { slug: "owner", type: "string" };

export const githubLatestRelease = {
  entity_id: "_PzCVPrBRuQQGv2a9yWLQ",
  name: "githubLatestRelease",
  type: "http_action",
  http_action: {
    service: github.entityId,
    parameters: [owner],
    request: { method: "GET", path: "/repos/{{params.owner}}/releases/latest" },
  },
} as const;

export const pageSize = 50;
export const notAnAction = { type: "query", entity_id: "AAAAAAAAAAAAAAAAAAAAA" };
`;

let root: string;

function write(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function installVite(slug: string): void {
  installDataAppVite(join(root, "data_apps", slug));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mb-http-action-files-"));
  // A repository may say its own JavaScript is CommonJS; the definitions load all the same.
  write("package.json", JSON.stringify({ type: "commonjs" }));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("findDefinitionFiles", () => {
  it("finds every metabase.http-actions.ts under collections/data_actions/, at any depth, sorted", async () => {
    for (const path of [LINEAR_DEFINITIONS, GITHUB_DEFINITIONS, ROOT_DEFINITIONS]) {
      write(path, "export {};\n");
    }
    write(join("collections", "data_actions", "github", "other.ts"), "export {};\n");
    write(join("collections", "data_actions", "github", "githublatestrelease.yaml"), "name: x\n");
    write(join("collections", "main", "metabase.http-actions.ts"), "export {};\n");
    write(join("services", "github.yaml"), "name: GitHub\n");

    expect(await findDefinitionFiles(root)).toEqual([
      GITHUB_DEFINITIONS,
      LINEAR_DEFINITIONS,
      ROOT_DEFINITIONS,
    ]);
  });

  it("finds none in a repository without collections/data_actions/", async () => {
    expect(await findDefinitionFiles(root)).toEqual([]);
  });
});

describe("loadDefinitionFiles", () => {
  it("loads a definition that imports the services file by relative path, with the service's entity ID", async () => {
    installVite("sales");
    write(join("services", "metabase.services.ts"), SERVICES);
    write(GITHUB_DEFINITIONS, GITHUB);

    expect(await loadDefinitionFiles(root, [GITHUB_DEFINITIONS])).toEqual([
      {
        file: GITHUB_DEFINITIONS,
        exportName: "githubLatestRelease",
        definition: {
          entity_id: "_PzCVPrBRuQQGv2a9yWLQ",
          name: "githubLatestRelease",
          type: "http_action",
          http_action: {
            service: "VUzxi6MLcA1ZH8b6GLL8N",
            parameters: [{ slug: "owner", type: "string" }],
            request: { method: "GET", path: "/repos/{{params.owner}}/releases/latest" },
          },
        },
      },
    ]);
  });

  it("loads every file with one data app's Vite, the first in byte order that has it installed", async () => {
    mkdirSync(join(root, "data_apps", "alpha"), { recursive: true });
    installVite("beta");
    write(join("services", "metabase.services.ts"), SERVICES);
    write(GITHUB_DEFINITIONS, GITHUB);
    write(
      LINEAR_DEFINITIONS,
      'export const linearProjects = { type: "http_action", name: "linearProjects" };\n',
    );

    const loaded = await loadDefinitionFiles(root, [GITHUB_DEFINITIONS, LINEAR_DEFINITIONS]);

    expect(loaded.map(({ file, exportName }) => ({ file, exportName }))).toEqual([
      { file: GITHUB_DEFINITIONS, exportName: "githubLatestRelease" },
      { file: LINEAR_DEFINITIONS, exportName: "linearProjects" },
    ]);
  });

  it("passes over a file in data_apps/, such as the .DS_Store macOS writes there", async () => {
    write(join("data_apps", ".DS_Store"), "");
    installVite("sales");
    write(join("services", "metabase.services.ts"), SERVICES);
    write(GITHUB_DEFINITIONS, GITHUB);

    const loaded = await loadDefinitionFiles(root, [GITHUB_DEFINITIONS]);

    expect(loaded.map(({ file, exportName }) => ({ file, exportName }))).toEqual([
      { file: GITHUB_DEFINITIONS, exportName: "githubLatestRelease" },
    ]);
  });

  it("refuses an HTTP action export whose entity_id isn't a string, naming the file and export", async () => {
    installVite("sales");
    write(
      ROOT_DEFINITIONS,
      'export const postMessage = { type: "http_action", entity_id: 7, name: "postMessage" };\n',
    );

    const error = await loadDefinitionFiles(root, [ROOT_DEFINITIONS]).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ValidationError, "expected ValidationError");
    expect(error.message).toBe(
      `${ROOT_DEFINITIONS}: the export postMessage is not an HTTP action's definition`,
    );
  });

  it("refuses when no data app has its dependencies installed, as definitions load with its Vite", async () => {
    mkdirSync(join(root, "data_apps", "sales"), { recursive: true });
    write(GITHUB_DEFINITIONS, GITHUB);

    const error = await loadDefinitionFiles(root, [GITHUB_DEFINITIONS]).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "Install a data app's dependencies (`npm install` in `data_apps/<slug>`) first: definitions load with its Vite.",
    );
  });
});

describe("loadDataAppHttpActionIds", () => {
  const APP_DEFINITIONS = join("data_apps", "sales", "src", "metabase.http-actions.ts");
  let previousCwd: string;

  beforeEach(() => {
    installVite("sales");
    write(join("services", "metabase.services.ts"), SERVICES);
    write(GITHUB_DEFINITIONS, GITHUB);
    previousCwd = process.cwd();
    process.chdir(root);
  });

  afterEach(() => {
    process.chdir(previousCwd);
  });

  it("lists the entity IDs of the HTTP actions the app's file exports, once each in byte order, and no other export's", async () => {
    write(
      ROOT_DEFINITIONS,
      'export const postMessage = { type: "http_action", entity_id: "PoStMeSsAgE0EnTiTy012" };\n',
    );
    write(
      APP_DEFINITIONS,
      [
        'import { githubLatestRelease } from "../../../collections/data_actions/github/metabase.http-actions";',
        'export { postMessage } from "../../../collections/data_actions/metabase.http-actions";',
        "export { githubLatestRelease };",
        "export const latestRelease = githubLatestRelease;",
        "export const pageSize = 50;",
        "",
      ].join("\n"),
    );

    expect(await loadDataAppHttpActionIds("sales")).toEqual([
      "PoStMeSsAgE0EnTiTy012",
      "_PzCVPrBRuQQGv2a9yWLQ",
    ]);
  });

  it("answers none for an app without the file, one made before it", async () => {
    expect(await loadDataAppHttpActionIds("sales")).toBeNull();
  });

  it("refuses an HTTP action export without an entity_id, naming the file and export", async () => {
    write(APP_DEFINITIONS, 'export const draft = { type: "http_action", name: "draft" };\n');

    const error = await loadDataAppHttpActionIds("sales").catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${APP_DEFINITIONS}: the export draft has no entity_id: export the definitions of the folders under collections/data_actions/.`,
    );
  });
});

describe("folderCollectionId", () => {
  it("reads the entity ID of the folder's file beside its directory", async () => {
    write(
      join("collections", "data_actions", "linear", "projects.yaml"),
      "name: Projects\nentity_id: Hq3vN8sLk2WpZ6tRm9YcB\nslug: projects\nnamespace: data-actions\n",
    );

    expect(await folderCollectionId(root, LINEAR_DEFINITIONS)).toBe("Hq3vN8sLk2WpZ6tRm9YcB");
  });

  it("answers none at the Data actions root", async () => {
    expect(await folderCollectionId(root, ROOT_DEFINITIONS)).toBeNull();
  });

  it("refuses a folder without its file", async () => {
    const error = await folderCollectionId(root, GITHUB_DEFINITIONS).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `Write the folder's file \`${join("collections", "data_actions", "github.yaml")}\` first.`,
    );
  });
});

const DIR = join("collections", "data_actions", "linear");

function actionFile(entityId: string, name: string): string {
  return `entity_id: ${entityId}\nname: ${name}\ntype: http_action\nserdes/meta:\n- model: Action\n`;
}

function filesIn(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(join(root, dir), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, readFileSync(join(root, dir, entry.name), "utf8")]),
  );
}

describe("findHttpActionFiles", () => {
  it("finds the HTTP action files at any depth, with their entity IDs, and no other file", async () => {
    write(
      join("collections", "data_actions", "rootaction.yaml"),
      actionFile("RRRRRRRRRRRRRRRRRRRRR", "x"),
    );
    write(join(DIR, "linearprojects.yaml"), actionFile("LLLLLLLLLLLLLLLLLLLLL", "y"));
    write(join(DIR, "deep", "deepaction.yaml"), actionFile("DDDDDDDDDDDDDDDDDDDDD", "z"));
    write(`${DIR}.yaml`, "name: Linear\nentity_id: CCCCCCCCCCCCCCCCCCCCC\nslug: linear\n");
    write(join(DIR, "updaterow.yaml"), "entity_id: TTTTTTTTTTTTTTTTTTTTT\ntype: implicit\n");
    write(join(DIR, "metabase.http-actions.ts"), "export {};\n");

    expect(await findHttpActionFiles(root)).toEqual([
      { path: join(DIR, "deep", "deepaction.yaml"), entityId: "DDDDDDDDDDDDDDDDDDDDD" },
      { path: join(DIR, "linearprojects.yaml"), entityId: "LLLLLLLLLLLLLLLLLLLLL" },
      {
        path: join("collections", "data_actions", "rootaction.yaml"),
        entityId: "RRRRRRRRRRRRRRRRRRRRR",
      },
    ]);
  });
});

describe("replaceHttpActionFiles", () => {
  const PROJECTS = "LLLLLLLLLLLLLLLLLLLLL";
  const ISSUES = "IIIIIIIIIIIIIIIIIIIII";

  function generated(entityId: string, fileName: string, dir = DIR) {
    return { dir, entityId, fileName, contents: actionFile(entityId, fileName) };
  }

  async function replace(
    files: ReturnType<typeof generated>[],
    refused: readonly string[] = [],
  ): ReturnType<typeof replaceHttpActionFiles> {
    return replaceHttpActionFiles(root, await findHttpActionFiles(root), files, new Set(refused));
  }

  it("renames a file whose name differs only in case, also on a disk that ignores case", async () => {
    write(join(DIR, "LinearProjects.yaml"), actionFile(PROJECTS, "old"));

    const change = await replace([generated(PROJECTS, "linearprojects.yaml")]);

    expect(change).toEqual({
      written: [
        {
          file: generated(PROJECTS, "linearprojects.yaml"),
          path: join(DIR, "linearprojects.yaml"),
          replaced: [join(DIR, "LinearProjects.yaml")],
        },
      ],
      refused: [],
      removed: [],
    });
    expect(filesIn(DIR)).toEqual({
      "linearprojects.yaml": actionFile(PROJECTS, "linearprojects.yaml"),
    });
  });

  it("refuses two actions that go to one file, writing neither and keeping their files", async () => {
    write(join(DIR, "projects.yaml"), actionFile(PROJECTS, "projects"));
    write(join(DIR, "issues.yaml"), actionFile(ISSUES, "issues"));
    const target = join(DIR, "linear.yaml");

    const change = await replace([
      generated(PROJECTS, "linear.yaml"),
      generated(ISSUES, "linear.yaml"),
    ]);

    expect(change).toEqual({
      written: [],
      refused: [
        {
          file: generated(PROJECTS, "linear.yaml"),
          reason: `${target} is also the file of the action ${ISSUES}: give one of them another name.`,
        },
        {
          file: generated(ISSUES, "linear.yaml"),
          reason: `${target} is also the file of the action ${PROJECTS}: give one of them another name.`,
        },
      ],
      removed: [],
    });
    expect(filesIn(DIR)).toEqual({
      "issues.yaml": actionFile(ISSUES, "issues"),
      "projects.yaml": actionFile(PROJECTS, "projects"),
    });
  });

  it("refuses a file that holds an action whose definition was refused, keeping both files", async () => {
    write(join(DIR, "projects.yaml"), actionFile(PROJECTS, "projects"));
    write(join(DIR, "issues.yaml"), actionFile(ISSUES, "issues"));

    const change = await replace([generated(ISSUES, "projects.yaml")], [PROJECTS]);

    expect(change).toEqual({
      written: [],
      refused: [
        {
          file: generated(ISSUES, "projects.yaml"),
          reason: `${join(DIR, "projects.yaml")} holds the action ${PROJECTS}, whose definition was refused: give this action another name, or fix that one first.`,
        },
      ],
      removed: [],
    });
    expect(filesIn(DIR)).toEqual({
      "issues.yaml": actionFile(ISSUES, "issues"),
      "projects.yaml": actionFile(PROJECTS, "projects"),
    });
  });

  it("refuses a file that holds something other than an HTTP action, such as a folder's file", async () => {
    const folderFile = "name: Linear\nentity_id: CCCCCCCCCCCCCCCCCCCCC\nslug: linear\n";
    write(`${DIR}.yaml`, folderFile);
    const dataActions = join("collections", "data_actions");

    const change = await replace([generated(PROJECTS, "linear.yaml", dataActions)]);

    expect(change).toEqual({
      written: [],
      refused: [
        {
          file: generated(PROJECTS, "linear.yaml", dataActions),
          reason: `${DIR}.yaml holds something other than an HTTP action: give the action another name.`,
        },
      ],
      removed: [],
    });
    expect(readFileSync(join(root, `${DIR}.yaml`), "utf8")).toBe(folderFile);
  });

  it("writes over the action's file at its name and removes the action's other files", async () => {
    write(join(DIR, "linearprojects.yaml"), actionFile(PROJECTS, "current"));
    write(join("collections", "data_actions", "copy.yaml"), actionFile(PROJECTS, "copy"));

    const change = await replace([generated(PROJECTS, "linearprojects.yaml")]);

    expect(change).toEqual({
      written: [
        {
          file: generated(PROJECTS, "linearprojects.yaml"),
          path: join(DIR, "linearprojects.yaml"),
          replaced: [join("collections", "data_actions", "copy.yaml")],
        },
      ],
      refused: [],
      removed: [],
    });
    expect(filesIn(DIR)).toEqual({
      "linearprojects.yaml": actionFile(PROJECTS, "linearprojects.yaml"),
    });
    expect(filesIn(join("collections", "data_actions"))).toEqual({});
  });

  it("writes over the file of an action no definition holds, which it reports removed", async () => {
    write(join(DIR, "projects.yaml"), actionFile(ISSUES, "projects"));

    const change = await replace([generated(PROJECTS, "projects.yaml")]);

    expect(change).toEqual({
      written: [
        {
          file: generated(PROJECTS, "projects.yaml"),
          path: join(DIR, "projects.yaml"),
          replaced: [],
        },
      ],
      refused: [],
      removed: [join(DIR, "projects.yaml")],
    });
    expect(filesIn(DIR)).toEqual({ "projects.yaml": actionFile(PROJECTS, "projects.yaml") });
  });
});
