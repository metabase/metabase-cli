import { assert, describe, expect, it } from "vitest";

import {
  ConfigError,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
} from "@metabase/client/errors";

import { type FetchDistTagsOptions, fetchNpmDistTags, NpmRegistryError } from "./npm-registry";

interface FakeCall {
  url: string;
  headers: Record<string, string>;
}

function makeFetch(response: Response | Promise<Response> | Error): {
  fetchImpl: typeof fetch;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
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

// Its password, `12/ter two`, holds an unencoded `/`, so the URL parses with `ada` as its host.
const PASSWORD_REGISTRY = "http://ada:12/ter two@127.0.0.1:1";
const PASSWORD_URL = `${PASSWORD_REGISTRY}/-/package/@metabase%2Fcli/dist-tags`;
const MASKED_URL = "http://***@127.0.0.1:1/-/package/@metabase%2Fcli/dist-tags";

async function failureOf(
  options: Pick<FetchDistTagsOptions, "fetchImpl" | "timeoutMs">,
): Promise<unknown> {
  return fetchNpmDistTags("@metabase/cli", {
    ...options,
    userAgent: CALLER_USER_AGENT,
    registry: PASSWORD_REGISTRY,
  }).then(
    () => null,
    (thrown: unknown) => thrown,
  );
}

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

  it("keeps a registry's userinfo and path in the URL it requests", async () => {
    const { fetchImpl, calls } = makeFetch(
      new Response(JSON.stringify({ latest: "0.1.2" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await fetchNpmDistTags("@metabase/cli", {
      fetchImpl,
      userAgent: CALLER_USER_AGENT,
      registry: "https://ada:hunter2@npm.example.com/api/npm/public//",
    });
    expect(calls.map((call) => call.url)).toEqual([
      "https://ada:hunter2@npm.example.com/api/npm/public/-/package/@metabase%2Fcli/dist-tags",
    ]);
  });

  it.each([
    [
      "whose host and port don't parse",
      "http://ada:hun/ter two@reg.example.invalid",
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
      const { fetchImpl, calls } = makeFetch(new TypeError("Failed to parse URL"));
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

describe("fetchNpmDistTags errors, for a registry URL holding a password", () => {
  it("masks it in a TimeoutError", async () => {
    const error = await failureOf({ fetchImpl: pendingAbortFetch, timeoutMs: 5 });
    assert(error instanceof TimeoutError, "expected TimeoutError");
    expect({ message: error.message, detail: error.developerDetail }).toEqual({
      message: "npm registry request timed out after 5ms",
      detail: { kind: "http", method: "GET", url: MASKED_URL, timeoutMs: 5 },
    });
  });

  it("masks it in a NetworkError, and in the runtime's message that quotes the URL it requested", async () => {
    const { fetchImpl, calls } = makeFetch(new TypeError(`Unable to fetch ${PASSWORD_URL}`));
    const error = await failureOf({ fetchImpl });
    assert(error instanceof NetworkError, "expected NetworkError");
    expect({
      message: error.message,
      detail: error.developerDetail,
      requested: calls.map((call) => call.url),
    }).toEqual({
      message: `could not reach npm registry: Unable to fetch ${MASKED_URL}`,
      detail: { method: "GET", url: MASKED_URL, cause: `Unable to fetch ${MASKED_URL}` },
      requested: [PASSWORD_URL],
    });
  });

  it("masks it in an NpmRegistryError", async () => {
    const rawBody = JSON.stringify({ error: "Not found" });
    const { fetchImpl } = makeFetch(new Response(rawBody, { status: 404 }));
    const error = await failureOf({ fetchImpl });
    assert(error instanceof NpmRegistryError, "expected NpmRegistryError");
    expect({ message: error.message, detail: error.developerDetail }).toEqual({
      message: `npm registry answered HTTP 404 for GET ${MASKED_URL}: Not found`,
      detail: { status: 404, url: MASKED_URL, rawBody },
    });
  });

  it.each([
    [
      "isn't JSON",
      "<html>",
      `${MASKED_URL}: invalid JSON: Unexpected token '<', "<html>" is not valid JSON`,
    ],
    ["isn't dist-tags", "{}", `${MASKED_URL}: value did not match expected schema`],
  ])("masks it in the ResponseShapeError for an answer that %s", async (_case, body, message) => {
    const { fetchImpl } = makeFetch(new Response(body, { status: 200 }));
    const error = await failureOf({ fetchImpl });
    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect({ message: error.message, detail: error.developerDetail }).toEqual({
      message,
      detail: { kind: "decoded", source: MASKED_URL, value: null },
    });
  });
});
