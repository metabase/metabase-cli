import { defineConfig } from "tsdown";

import manifest from "./package.json" with { type: "json" };

// The export map is the surface, so it is also the entry list.
const entry = Object.values(manifest.exports).map((target) =>
  target.replace(/^\.\/dist\/(.+)\.js$/, "./src/$1.ts"),
);

export default defineConfig({
  entry,
  format: "esm",
  platform: "node",
  target: "node20.3",
  dts: true,
  // The export map names `.js`, which for a `"type": "module"` package is already unambiguously ESM.
  fixedExtension: false,
  clean: true,
});
