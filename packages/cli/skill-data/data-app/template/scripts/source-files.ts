import { readdirSync } from "node:fs";
import { join } from "node:path";

const SOURCE_FILE = /\.tsx?$/;
const SKIPPED = /\.test\.tsx?$|^src\/(?:test\/|metabase\.[a-z]+\.ts$|components\/(?:ui|app)\/)/;

// The app's own source files, as `src/...` paths under `folder`, a folder's files before its
// subfolders'. Only regular files are read and only real folders walked, so a symlink, a loop of
// them or a folder named like a source file never stops the check.
export function sourceFiles(folder: string): string[] {
  const files: string[] = [];
  const folders = ["src"];
  for (const current of folders) {
    for (const entry of readdirSync(join(folder, current), { withFileTypes: true })) {
      const path = `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        folders.push(path);
      } else if (entry.isFile() && SOURCE_FILE.test(path) && !SKIPPED.test(path)) {
        files.push(path);
      }
    }
  }
  return files;
}
