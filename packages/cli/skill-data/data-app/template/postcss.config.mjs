import tailwindcss from "@tailwindcss/postcss";
import { build } from "cn/build";

// Tailwind runs through PostCSS, not a Vite plugin: the SDK's dev server builds the app bundle
// with `configFile: false`, so a plugin in vite.config.ts never reaches `npm run dev`.

function refitCnTablesForNextRebuild() {
  return {
    postcssPlugin: "refit-cn-tables-for-next-rebuild",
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
refitCnTablesForNextRebuild.postcss = true;

export default { plugins: [refitCnTablesForNextRebuild(), tailwindcss()] };
