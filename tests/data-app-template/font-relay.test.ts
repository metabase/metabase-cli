import { OutgoingMessage } from "node:http";
import { describe, expect, it } from "vitest";

import {
  INSTANCE_FONTS_PATH,
  dropCredentials,
} from "../../packages/cli/skill-data/data-app/template/scripts/font-relay";

describe("the preview's font relay", () => {
  it("matches a font file's path under app/fonts/ and nothing beside or above it", () => {
    const relays = (path: string) => new RegExp(INSTANCE_FONTS_PATH).test(path);
    expect(
      [
        "/app/fonts/Lato/lato-v16-latin-regular.woff2",
        "/app/fonts/PT_Serif/PTSerif-Bold.woff2",
        "/app/fonts/../../api/user/current",
        "/app/fonts/%2e%2e/%2E%2E/api/user/current",
        "/app/fonts/a%2fb.woff2",
        "/app/fonts\\..\\..\\api\\user\\current",
        "/app/fontsX/../../api/user/current",
        "/api/user/current",
      ].map(relays),
    ).toEqual([true, true, false, false, false, false, false, false]);
  });

  it("sends the instance no cookie and no Authorization header", () => {
    const request = new OutgoingMessage();
    request.setHeader("cookie", "metabase.SESSION=a");
    request.setHeader("authorization", "Bearer b");
    request.setHeader("accept", "font/woff2");
    dropCredentials(request);
    expect({ ...request.getHeaders() }).toEqual({ accept: "font/woff2" });
  });
});
