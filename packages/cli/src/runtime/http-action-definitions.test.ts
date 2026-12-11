import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError, ValidationError } from "@metabase/client/errors";

import {
  findDefinitionFiles,
  folderCollectionId,
  loadDefinitionFiles,
} from "./http-action-definitions";

// The repository's own Vite, which vitest runs on. It predates `runnerImport`, so the data app's
// `vite` package below provides it on Vite's SSR loader: TypeScript and extensionless imports go
// through a real Vite transform, as they do with a data app's Vite.
const REPO_VITE = dirname(
  createRequire(createRequire(import.meta.url).resolve("vitest/package.json")).resolve(
    "vite/package.json",
  ),
);

const VITE_SHIM = `import { createServer } from ${JSON.stringify(pathToFileURL(join(REPO_VITE, "dist", "node", "index.js")).href)};

export async function runnerImport(path, config) {
  const server = await createServer({
    ...config,
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    return { module: await server.ssrLoadModule(path) };
  } finally {
    await server.close();
  }
}
`;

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
  write(join("data_apps", slug, "node_modules", "vite", "index.js"), VITE_SHIM);
  write(
    join("data_apps", slug, "node_modules", "vite", "package.json"),
    JSON.stringify({ name: "vite", type: "module", exports: "./index.js" }),
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mb-http-action-definitions-"));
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
