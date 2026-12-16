import tailwindcss from "@tailwindcss/postcss";
import { build } from "cn/build";

// Tailwind runs through PostCSS, not a Vite plugin: the SDK's dev server builds the app bundle
// with `configFile: false`, so a plugin in vite.config.ts never reaches `npm run dev`.

// The preview's rebuild after an edit builds src/index.css, and this refits the cn merge tables
// to src/ as it does (`npm run cn:tables`, about 60 ms). A refit that changes them is itself an
// edit under src/, so the rebuild after it merges with fresh tables. The write lands after the
// bundle has read the tables, which is why `npm run build` refits first.
function cnTables() {
  return {
    postcssPlugin: "cn-tables",
    async Once(_root, { result }) {
      if (result.opts.from?.endsWith("/src/index.css") !== true) {
        return;
      }
      await build({
        cwd: import.meta.dirname,
        content: ["src"],
        css: "src/index.css",
        out: "src/lib/cn-tables.ts",
      });
    },
  };
}
cnTables.postcss = true;

export default { plugins: [cnTables(), tailwindcss()] };
