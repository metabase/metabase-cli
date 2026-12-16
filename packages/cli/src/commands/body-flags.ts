import { pathArg } from "../runtime/citty";

export const bodyInputFlags = {
  body: { type: "string", description: "Inline JSON body" },
  file: pathArg({ type: "string", description: "Path to JSON body file" }),
} as const;
