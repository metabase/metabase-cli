import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "upload",
  description: "Upload CSV files into Metabase",
  details: `\`mb upload csv\` creates a table, and \`mb upload append\` and \`mb upload replace\` change a table that a CSV upload created. On a server with ${featureMention("uploadSizeLimit")}, a file can be at most 50 MB.`,
  subCommands: {
    csv: () => import("./csv").then((m) => m.default),
    append: () => import("./append").then((m) => m.default),
    replace: () => import("./replace").then((m) => m.default),
  },
});
