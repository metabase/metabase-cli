import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { NetworkError } from "../errors";
import { captureFetch, type FetchScript, thrownBy } from "../testing/fetch-capture";

import { openDownload } from "./download";
import { HttpError } from "./errors";

const JAR_URL = "https://downloads.example.com/enterprise/v1.66.0/metabase.jar";

function installFetch(script: FetchScript): void {
  vi.stubGlobal("fetch", captureFetch(script).fetch);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("openDownload", () => {
  it("answers the body as it arrives", async () => {
    installFetch([new Response("jar bytes")]);

    const body = await openDownload(JAR_URL, { signal: new AbortController().signal });

    expect(await new Response(body).text()).toBe("jar bytes");
  });

  it("throws HttpError for an answer other than 2xx", async () => {
    installFetch([new Response("NoSuchKey", { status: 404, statusText: "Not Found" })]);

    const error = await thrownBy(() =>
      openDownload(JAR_URL, { signal: new AbortController().signal }),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect({
      message: error.message,
      status: error.status,
      kind: error.kind,
      method: error.developerDetail.method,
      url: error.developerDetail.url,
    }).toEqual({
      message: "the download answered 404 Not Found",
      status: 404,
      kind: "route-missing",
      method: "GET",
      url: JAR_URL,
    });
  });

  it("maps a server that does not answer to a host-aware NetworkError", async () => {
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND downloads.example.com"), {
      code: "ENOTFOUND",
    });
    installFetch([Object.assign(new TypeError("fetch failed"), { cause })]);

    const error = await thrownBy(() =>
      openDownload(JAR_URL, { signal: new AbortController().signal }),
    );

    assert(error instanceof NetworkError, "expected NetworkError");
    expect(error.message).toBe(
      "Could not reach Metabase: Host not found: downloads.example.com — check the URL.",
    );
  });
});
