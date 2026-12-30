import { ConfigError } from "@metabase/client/errors";

/** The `node` that loads an app's TypeScript is missing. */
export class NodeNotFoundError extends ConfigError {
  constructor() {
    super("node is not installed or not on PATH");
    this.name = "NodeNotFoundError";
  }
}

/** The app's own Vite could not load `file`, one of the app's TypeScript files. */
export class DefinitionsLoadError extends ConfigError {
  constructor(file: string, stderr: string) {
    super(`could not load ${file} (run \`npm install\` there first): ${stderr.trim()}`);
    this.name = "DefinitionsLoadError";
  }
}
