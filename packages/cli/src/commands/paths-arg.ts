import { REST_POSITIONAL } from "./argv";

export const pathsArg = {
  [REST_POSITIONAL]: {
    type: "positional",
    description: "One or more files or folders, from the current directory",
    required: true,
  },
} as const;
