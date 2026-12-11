import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// The repository's own Vite, which vitest runs on. It predates `runnerImport`, so the package below
// provides it on Vite's SSR loader: TypeScript and extensionless imports go through a real Vite
// transform, as they do with a data app's Vite.
const REPO_VITE = dirname(
  createRequire(createRequire(import.meta.url).resolve("vitest/package.json")).resolve(
    "vite/package.json",
  ),
);

const VITE_ENTRY = pathToFileURL(join(REPO_VITE, "dist", "node", "index.js")).href;

const RUNNER_IMPORT = `import { createServer } from ${JSON.stringify(VITE_ENTRY)};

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

/** Installs a `vite` package with `runnerImport` in the data app at `appDir`, as `npm install` would. */
export function installDataAppVite(appDir: string): void {
  const dir = join(appDir, "node_modules", "vite");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.js"), RUNNER_IMPORT);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "vite", type: "module", exports: "./index.js" }),
  );
}
