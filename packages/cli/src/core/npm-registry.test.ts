import { assert, describe, expect, it } from "vitest";

import {
  ConfigError,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
} from "@metabase/client/errors";

import { fetchNpmDistTags, NpmRegistryError } from "./npm-registry";

interface FakeCall {
  url: string;
  headers: Record<string, string>;
}

// Refuses a URL holding userinfo, as fetch does.
function makeFetch(response: Response | Promise<Response> | Error): {
  fetchImpl: typeof fetch;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: new Request(input).url,
      headers: headersToRecord(init?.headers),
    });
    if (response instanceof Error) {
      throw response;
    }
    return response;
  };
  return { fetchImpl, calls };
}

function headersToRecord(init: RequestInit["headers"]): Record<string, string> {
  const record: Record<string, string> = {};
  if (!init) {
    return record;
  }
  if (init instanceof Headers) {
    init.forEach((value, key) => {
      record[key.toLowerCase()] = value;
    });
    return record;
  }
  if (Array.isArray(init)) {
    for (const entry of init) {
      const [key, value] = entry;
      if (typeof key === "string" && typeof value === "string") {
        record[key.toLowerCase()] = value;
      }
    }
    return record;
  }
  for (const [key, value] of Object.entries(init)) {
    if (typeof value === "string") {
      record[key.toLowerCase()] = value;
    } else if (Array.isArray(value)) {
      record[key.toLowerCase()] = value.join(", ");
    }
  }
  return record;
}

const pendingAbortFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("aborted", "AbortError"));
    });
  });

const CALLER_USER_AGENT = "metabase-cli/9.9.9";
const AT_REFUSAL =
  "npm registry URL is not valid: an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.";

describe("fetchNpmDistTags", () => {
  it("hits /-/package/<scope%2Fname>/dist-tags on the default registry", async () => {
    const { fetchImpl, calls } = makeFetch(
      new Response(JSON.stringify({ latest: "1.2.3", beta: "1.3.0-beta.1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const result = await fetchNpmDistTags("@metabase/cli", {
      fetchImpl,
      userAgent: CALLER_USER_AGENT,
    });
    expect(result).toEqual({ latest: "1.2.3", beta: "1.3.0-beta.1" });
    expect(calls).toEqual([
      {
        url: "https://registry.npmjs.org/-/package/@metabase%2Fcli/dist-tags",
        headers: {
          accept: "application/json",
          "user-agent": CALLER_USER_AGENT,
        },
      },
    ]);
  });

  it("honors a custom registry URL and trims trailing slashes", async () => {
    const { fetchImpl, calls } = makeFetch(
      new Response(JSON.stringify({ latest: "0.1.2" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await fetchNpmDistTags("@metabase/cli", {
      fetchImpl,
      userAgent: CALLER_USER_AGENT,
      registry: "http://localhost:1234///",
    });
    expect(calls[0]?.url).toBe("http://localhost:1234/-/package/@metabase%2Fcli/dist-tags");
  });

  it.each([
    [
      "a port and a path",
      "http://reg.example.com:4873/api/npm/public//",
      "http://reg.example.com:4873/api/npm/public",
    ],
    [
      "an encoded `@` in its path",
      "https://reg.example.com/%40team/",
      "https://reg.example.com/%40team",
    ],
    ["a password", "https://ada:hunter2@reg.example.com/npm/", "https://reg.example.com/npm"],
    [
      "a query and a fragment",
      "https://reg.example.com/npm?token=t0k3n#top",
      "https://reg.example.com/npm",
    ],
  ])("requests, for a registry URL with %s, a URL fetch accepts", async (_case, registry, base) => {
    const { fetchImpl, calls } = makeFetch(new Response(JSON.stringify({ latest: "0.1.2" })));
    await fetchNpmDistTags("@metabase/cli", { fetchImpl, userAgent: CALLER_USER_AGENT, registry });
    expect(calls.map((call) => call.url)).toEqual([`${base}/-/package/@metabase%2Fcli/dist-tags`]);
  });

  it.each([
    [
      "whose password makes the port unparseable",
      "http://ada:hun/ter two@reg.example.invalid",
      AT_REFUSAL,
    ],
    [
      "whose password reads as a port",
      "http://127.0.0.1:45999/ter two@reg.example.invalid",
      AT_REFUSAL,
    ],
    ["with an `@` in its path", "https://reg.example.invalid/@team", AT_REFUSAL],
    [
      "whose port doesn't parse",
      "http://reg.example.invalid:port",
      "npm registry URL must have a valid host and port",
    ],
    [
      "with no scheme",
      "ada:hunter2@reg.example.invalid",
      "npm registry URL must start with http:// or https://",
    ],
  ])(
    "refuses a registry URL %s, quoting none of it and requesting nothing",
    async (_case, registry, message) => {
      const { fetchImpl, calls } = makeFetch(new Response(JSON.stringify({ latest: "0.1.2" })));
      const error = await fetchNpmDistTags("@metabase/cli", {
        fetchImpl,
        userAgent: CALLER_USER_AGENT,
        registry,
      }).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      assert(error instanceof ConfigError, "expected ConfigError");
      expect({ message: error.message, detail: error.developerDetail, calls }).toEqual({
        message,
        detail: null,
        calls: [],
      });
    },
  );

  it("URL-encodes the scope separator only (keeps @ literal)", async () => {
    const { fetchImpl, calls } = makeFetch(
      new Response(JSON.stringify({ latest: "0.0.1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await fetchNpmDistTags("unscoped-pkg", { fetchImpl, userAgent: CALLER_USER_AGENT });
    expect(calls[0]?.url).toBe("https://registry.npmjs.org/-/package/unscoped-pkg/dist-tags");
  });

  it("throws NetworkError when fetch rejects with a connection failure", async () => {
    const { fetchImpl } = makeFetch(new TypeError("connect ECONNREFUSED 127.0.0.1:1234"));
    let captured: unknown;
    try {
      await fetchNpmDistTags("@metabase/cli", {
        fetchImpl,
        userAgent: CALLER_USER_AGENT,
        registry: "http://localhost:1234",
      });
    } catch (error) {
      captured = error;
    }
    expect(captured).toBeInstanceOf(NetworkError);
    if (captured instanceof NetworkError) {
      expect(captured.message).toBe(
        "could not reach npm registry: connect ECONNREFUSED 127.0.0.1:1234",
      );
    }
  });

  it("throws TimeoutError when the timeout signal aborts", async () => {
    let captured: unknown;
    try {
      await fetchNpmDistTags("@metabase/cli", {
        fetchImpl: pendingAbortFetch,
        userAgent: CALLER_USER_AGENT,
        timeoutMs: 5,
      });
    } catch (error) {
      captured = error;
    }
    expect(captured).toBeInstanceOf(TimeoutError);
    if (captured instanceof TimeoutError) {
      expect(captured.message).toBe("npm registry request timed out after 5ms");
    }
  });

  it("throws NpmRegistryError carrying the registry's own answer for a 404", async () => {
    const { fetchImpl } = makeFetch(
      new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        statusText: "Not Found",
        headers: { "content-type": "application/json" },
      }),
    );
    const fetching = fetchNpmDistTags("@no/such-thing", {
      fetchImpl,
      userAgent: CALLER_USER_AGENT,
    });
    await expect(fetching).rejects.toBeInstanceOf(NpmRegistryError);
    await expect(fetching).rejects.toThrow(
      "npm registry answered HTTP 404 for GET https://registry.npmjs.org/-/package/@no%2Fsuch-thing/dist-tags: Not found",
    );
  });

  it("names only the status when the registry's answer is not its error envelope", async () => {
    const { fetchImpl } = makeFetch(
      new Response("<html>Bad Gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );
    const error = await fetchNpmDistTags("@metabase/cli", {
      fetchImpl,
      userAgent: CALLER_USER_AGENT,
    }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    assert(error instanceof NpmRegistryError);
    expect(error.message).toBe(
      "npm registry answered HTTP 502 for GET https://registry.npmjs.org/-/package/@metabase%2Fcli/dist-tags",
    );
  });

  it("throws ResponseShapeError when a dist-tag names no version", async () => {
    const { fetchImpl } = makeFetch(
      new Response(JSON.stringify({ latest: "1.2.3", beta: "not-a-version" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      fetchNpmDistTags("@metabase/cli", { fetchImpl, userAgent: CALLER_USER_AGENT }),
    ).rejects.toBeInstanceOf(ResponseShapeError);
  });

  it("throws ResponseShapeError when the registry omits `latest`", async () => {
    const { fetchImpl } = makeFetch(
      new Response(JSON.stringify({ beta: "1.0.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      fetchNpmDistTags("@metabase/cli", { fetchImpl, userAgent: CALLER_USER_AGENT }),
    ).rejects.toBeInstanceOf(ResponseShapeError);
  });
});
