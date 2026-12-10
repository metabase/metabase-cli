import { Readable } from "node:stream";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: setValueCommand } = await import("./set-value");

const SERVER_URL = "http://mb.example.com";
const SERVICES_URL = `${SERVER_URL}/api/ee/http-service`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const VALUE_ON_STDIN =
  "the value is read from stdin or from the environment variable --from-env names, so that it never lands in shell history or a process list: pipe it in, or give --from-env <NAME>";

const LINEAR_ID = "912P1K0v8o8pu4tx42FtX";

const LINEAR = {
  id: 3,
  entity_id: LINEAR_ID,
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [
    {
      name: "linear_api_key",
      description: "A personal API key with Read permission",
      allowed_hosts: ["https://api.linear.app"],
    },
  ],
  variables: [
    { name: "linear_api_url", description: "The API root", default: "https://api.linear.app" },
  ],
  request: { url: "{{variables.linear_api_url}}/graphql" },
  response: { cache: { ttl_seconds: 300 } },
  action_count: 2,
  status: "needs-setup",
  status_reasons: ["These secrets aren't set: linear_api_key."],
  can_write: false,
};

// A custom service that lists no details of the secrets and variables its actions use.
const CRM = {
  ...LINEAR,
  id: 4,
  entity_id: "cRmSeRvIcE0ExAmPlE0x1",
  name: "CRM",
  description: null,
  builtin: null,
  secrets: null,
  variables: null,
  request: { url: "https://crm.example.com" },
  response: null,
  action_count: 1,
};

const UNSET_SECRET = {
  id: 11,
  service_entity_id: LINEAR_ID,
  name: "linear_api_key",
  allowed_hosts: [],
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: false,
};

const SET_SECRET = {
  ...UNSET_SECRET,
  allowed_hosts: ["https://api.linear.app"],
  creator_id: 1,
  set: true,
};

const UNSET_VARIABLE = {
  id: 21,
  service_entity_id: LINEAR_ID,
  name: "linear_api_url",
  value: null,
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: false,
};

const SET_VARIABLE = { ...UNSET_VARIABLE, value: "https://linear.example.com", set: true };

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  requests: string[];
  sent: unknown[];
}

interface MockStdin {
  isTTY: boolean;
  pause: () => void;
  unref: () => void;
  [Symbol.asyncIterator]: () => AsyncIterator<string>;
}

const noop = (): void => {};

const originalStdin = process.stdin;

function setStdin(replacement: MockStdin | NodeJS.ReadStream): void {
  Object.defineProperty(process, "stdin", {
    value: replacement,
    configurable: true,
    writable: true,
  });
}

function piped(content: string): MockStdin {
  return {
    isTTY: false,
    pause: noop,
    unref: noop,
    [Symbol.asyncIterator]() {
      return Readable.from([content])[Symbol.asyncIterator]();
    },
  };
}

function terminal(): MockStdin {
  return { ...piped(""), isTTY: true };
}

let home: TempConfigHome;
let previousExitCode: typeof process.exitCode;

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", probeAt(SERVER_MAJOR, { "data-apps": true }), {
    url: SERVER_URL,
    apiKey: "secret-key",
  });
});

afterEach(() => {
  setStdin(originalStdin);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  home.cleanup();
  process.exitCode = previousExitCode;
});

async function run(
  args: string[],
  stdin: MockStdin,
  script: FetchScript = [],
  format: "text" | "json" = "text",
): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  setStdin(stdin);
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(setValueCommand, { rawArgs: ["--format", format, ...args] });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return {
    stdout,
    stderr,
    exitCode,
    requests: capture.calls.map((call) => `${call.method} ${call.url}`),
    sent: capture.calls.flatMap((call) =>
      typeof call.body === "string"
        ? [parseJson(call.body, z.unknown(), { source: "request" })]
        : [],
    ),
  };
}

describe("http-service set-value, how the value arrives", () => {
  it("refuses a value given as an argument, without reading stdin or calling Metabase", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key", "lin_api_x"],
      piped("lin_api_x\n"),
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${VALUE_ON_STDIN}\n`,
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });

  it("refuses a value given as --value", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--value", "lin_api_x"],
      piped("lin_api_x\n"),
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${VALUE_ON_STDIN}\n`,
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });

  it("refuses a terminal on stdin, where the value would be typed in view", async () => {
    const result = await run(["Linear", "--secret", "linear_api_key"], terminal());

    expect(result).toEqual({
      stdout: "",
      stderr: `stdin is a terminal; ${VALUE_ON_STDIN}\n`,
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });

  it("refuses an empty value, a lone newline included", async () => {
    const result = await run(["Linear", "--secret", "linear_api_key"], piped("\n"));

    expect(result).toEqual({
      stdout: "",
      stderr: "stdin held no value: pipe the value in\n",
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });
});

describe("http-service set-value --secret", () => {
  it("sets a stored secret with PUT, the stdin value without its newline, and the origins its service lists", async () => {
    const result = await run(["Linear", "--secret", "linear_api_key"], piped("lin_api_x\n"), [
      jsonResponse([LINEAR]),
      jsonResponse([UNSET_SECRET]),
      jsonResponse(SET_SECRET),
    ]);

    expect(result).toEqual({
      stdout: "Set the secret linear_api_key of Linear, sent only to https://api.linear.app.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `PUT ${SERVICES_URL}/3/secret/11`,
      ],
      sent: [{ value: "lin_api_x", allowed_hosts: ["https://api.linear.app"] }],
    });
  });

  it("prints the secret it set, never its value, in the JSON format", async () => {
    const result = await run(
      ["linear", "--secret", "linear_api_key"],
      piped("lin_api_x\n"),
      [jsonResponse([LINEAR]), jsonResponse([UNSET_SECRET]), jsonResponse(SET_SECRET)],
      "json",
    );

    expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
      kind: "secret",
      name: "linear_api_key",
      set: true,
      allowed_hosts: ["https://api.linear.app"],
      default: null,
      url: `${SERVER_URL}/data-studio/services/3/secrets/11`,
    });
    expect(result.stdout).not.toContain("lin_api_x");
  });

  it("keeps a secret's own origins over those its service lists", async () => {
    const stored = { ...SET_SECRET, allowed_hosts: ["https://linear.internal.example.com"] };

    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--overwrite"],
      piped("lin_api_y"),
      [jsonResponse([LINEAR]), jsonResponse([stored]), jsonResponse(stored)],
    );

    expect(result.sent).toEqual([
      { value: "lin_api_y", allowed_hosts: ["https://linear.internal.example.com"] },
    ]);
  });

  it("sends the --allowed-host origins over a secret's own", async () => {
    const given = ["https://a.example.com", "https://b.example.com:8443"];

    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--allowed-host", given.join(","), "--overwrite"],
      piped("lin_api_x\n"),
      [
        jsonResponse([LINEAR]),
        jsonResponse([SET_SECRET]),
        jsonResponse({ ...SET_SECRET, allowed_hosts: given }),
      ],
    );

    expect(result.sent).toEqual([{ value: "lin_api_x", allowed_hosts: given }]);
    expect(result.stdout).toBe(
      "Set the secret linear_api_key of Linear, sent only to https://a.example.com, https://b.example.com:8443.\n",
    );
  });

  it("refuses an --allowed-host that isn't an origin, before reading stdin", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--allowed-host", "https://api.linear.app/graphql"],
      piped("lin_api_x\n"),
    );

    expect(result).toEqual({
      stdout: "",
      stderr:
        "--allowed-host https://api.linear.app/graphql must be an origin, scheme://host[:port], with scheme http or https and no path\n",
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });

  it("asks for --allowed-host when neither the secret nor its service has origins, and sends nothing", async () => {
    const unlisted = { ...UNSET_SECRET, service_entity_id: CRM.entity_id, name: "crm_api_token" };

    const result = await run(["CRM", "--secret", "crm_api_token"], piped("crm_x\n"), [
      jsonResponse([LINEAR, CRM]),
      jsonResponse([unlisted]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}the secret crm_api_token of CRM allows no origin yet, and its service lists none for it: give the origins it may be sent to with --allowed-host <origin>[,<origin>...]\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/4/secret`],
      sent: [],
    });
  });

  it("creates a secret with POST for a name no stored secret has", async () => {
    const stored = { ...UNSET_SECRET, service_entity_id: CRM.entity_id, name: "CRM_API_TOKEN" };
    const created = {
      ...stored,
      id: 12,
      name: "crm_api_token",
      allowed_hosts: ["https://crm.example.com"],
      set: true,
    };

    const result = await run(
      [
        "cRmSeRvIcE0ExAmPlE0x1",
        "--secret",
        "crm_api_token",
        "--allowed-host",
        "https://crm.example.com",
      ],
      piped("crm_x\r\n"),
      [
        jsonResponse([LINEAR, CRM]),
        jsonResponse([stored, { name: "crm_api_token", set: false }]),
        jsonResponse(created),
      ],
    );

    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/4/secret`,
      `POST ${SERVICES_URL}/4/secret`,
    ]);
    expect(result.sent).toEqual([
      { name: "crm_api_token", value: "crm_x", allowed_hosts: ["https://crm.example.com"] },
    ]);
    expect(result.exitCode).toBe(0);
  });

  it("creates a secret under a name nothing uses yet, saying so beside the names the service has", async () => {
    const created = { ...SET_SECRET, id: 13, name: "linear_key" };

    const result = await run(
      ["Linear", "--secret", "linear_key", "--allowed-host", "https://api.linear.app"],
      piped("lin_api_x\n"),
      [jsonResponse([LINEAR]), jsonResponse([UNSET_SECRET]), jsonResponse(created)],
    );

    expect(result).toEqual({
      stdout: "Set the secret linear_key of Linear, sent only to https://api.linear.app.\n",
      stderr: `${NEWER_NOTICE}nothing in Linear uses the secret linear_key yet; its secrets: linear_api_key\n`,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `POST ${SERVICES_URL}/3/secret`,
      ],
      sent: [{ name: "linear_key", value: "lin_api_x", allowed_hosts: ["https://api.linear.app"] }],
    });
  });

  it("refuses a name that a placeholder cannot refer to, before reading stdin", async () => {
    const result = await run(["Linear", "--secret", "linear-api-key"], piped("lin_api_x\n"));

    expect(result).toEqual({
      stdout: "",
      stderr: "--secret must start with a letter and hold only letters, digits and underscores\n",
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });
});

describe("http-service set-value --variable", () => {
  it("sets a stored variable with PUT and the stdin value", async () => {
    const result = await run(
      ["3", "--variable", "linear_api_url"],
      piped("https://linear.example.com\n"),
      [jsonResponse([LINEAR]), jsonResponse([UNSET_VARIABLE]), jsonResponse(SET_VARIABLE)],
    );

    expect(result).toEqual({
      stdout: "Set the variable linear_api_url of Linear.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `PUT ${SERVICES_URL}/3/variable/21`,
      ],
      sent: [{ value: "https://linear.example.com" }],
    });
  });

  it("creates a variable with POST for a name no stored variable has", async () => {
    const result = await run(["Linear", "--variable", "linear_team"], piped("ENG\n"), [
      jsonResponse([LINEAR]),
      jsonResponse([UNSET_VARIABLE, { name: "linear_team", set: false }]),
      jsonResponse({ ...SET_VARIABLE, id: 22, name: "linear_team", value: "ENG" }),
    ]);

    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/3/variable`,
      `POST ${SERVICES_URL}/3/variable`,
    ]);
    expect(result.sent).toEqual([{ name: "linear_team", value: "ENG" }]);
  });

  it("creates a variable under a name nothing uses yet, saying so", async () => {
    const result = await run(["Linear", "--variable", "linear_org"], piped("acme\n"), [
      jsonResponse([LINEAR]),
      jsonResponse([UNSET_VARIABLE]),
      jsonResponse({ ...SET_VARIABLE, id: 23, name: "linear_org", value: "acme" }),
    ]);

    expect(result).toEqual({
      stdout: "Set the variable linear_org of Linear.\n",
      stderr: `${NEWER_NOTICE}nothing in Linear uses the variable linear_org yet; its variables: linear_api_url\n`,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `POST ${SERVICES_URL}/3/variable`,
      ],
      sent: [{ name: "linear_org", value: "acme" }],
    });
  });

  it("refuses --allowed-host, which only a secret has", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_api_url", "--allowed-host", "https://api.linear.app"],
      piped("https://linear.example.com\n"),
    );

    expect(result.stderr).toBe("--allowed-host applies to a --secret only\n");
    expect(result.exitCode).toBe(2);
    expect(result.requests).toEqual([]);
  });
});

describe("http-service set-value, what it sets", () => {
  it.each([
    [["Linear"], "give --secret <name> or --variable <name>"],
    [
      ["Linear", "--secret", "linear_api_key", "--variable", "linear_api_url"],
      "--secret cannot be combined with --variable",
    ],
  ])("refuses %j before reading stdin", async (args, message) => {
    const result = await run(args, piped("x\n"));

    expect(result.stderr).toBe(`${message}\n`);
    expect(result.exitCode).toBe(2);
    expect(result.requests).toEqual([]);
  });

  it("refuses a service no id, entity ID or name matches", async () => {
    const result = await run(["Slack", "--secret", "slack_bot_token"], piped("xoxb-1\n"), [
      jsonResponse([LINEAR, CRM]),
    ]);

    expect(result.stderr).toBe(
      `${NEWER_NOTICE}no service has the id, entity ID or name "Slack"; mb http-service list lists them\n`,
    );
    expect(result.exitCode).toBe(1);
    expect(result.requests).toEqual([`GET ${SERVICES_URL}`]);
  });

  it("refuses a reference that names two services, one by its id and one by its name", async () => {
    const named = { ...CRM, name: "3" };

    const result = await run(["3", "--secret", "crm_api_token"], piped("crm_x\n"), [
      jsonResponse([LINEAR, named]),
    ]);

    expect(result.stderr).toBe(
      `${NEWER_NOTICE}"3" names more than one service: Linear (id 3, entity ID ${LINEAR_ID}), 3 (id 4, entity ID cRmSeRvIcE0ExAmPlE0x1); give its entity ID\n`,
    );
    expect(result.exitCode).toBe(2);
    expect(result.requests).toEqual([`GET ${SERVICES_URL}`]);
  });
});

describe("http-service set-value --from-env", () => {
  it("sets the value of the environment variable it names, without reading stdin", async () => {
    vi.stubEnv("LINEAR_SERVICE_TOKEN", "lin_api_env");

    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--from-env", "LINEAR_SERVICE_TOKEN"],
      terminal(),
      [jsonResponse([LINEAR]), jsonResponse([UNSET_SECRET]), jsonResponse(SET_SECRET)],
    );

    expect(result).toEqual({
      stdout: "Set the secret linear_api_key of Linear, sent only to https://api.linear.app.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `PUT ${SERVICES_URL}/3/secret/11`,
      ],
      sent: [{ value: "lin_api_env", allowed_hosts: ["https://api.linear.app"] }],
    });
  });

  it.each([
    [undefined, "the environment variable LINEAR_SERVICE_TOKEN isn't set"],
    [" \n", "the environment variable LINEAR_SERVICE_TOKEN is blank"],
  ])(
    "refuses a variable whose value is %j, naming it, without calling Metabase",
    async (value, message) => {
      vi.stubEnv("LINEAR_SERVICE_TOKEN", value);

      const result = await run(
        ["Linear", "--secret", "linear_api_key", "--from-env", "LINEAR_SERVICE_TOKEN"],
        piped("lin_api_x\n"),
      );

      expect(result).toEqual({
        stdout: "",
        stderr: `${message}\n`,
        exitCode: 2,
        requests: [],
        sent: [],
      });
    },
  );

  it("refuses a DATA_APP_PUBLIC_ variable, whose value a data app's build hands to every viewer", async () => {
    vi.stubEnv("DATA_APP_PUBLIC_LINEAR_TOKEN", "lin_api_env");

    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--from-env", "DATA_APP_PUBLIC_LINEAR_TOKEN"],
      terminal(),
    );

    expect(result).toEqual({
      stdout: "",
      stderr:
        "--from-env DATA_APP_PUBLIC_LINEAR_TOKEN: a data app's build puts each DATA_APP_PUBLIC_ variable in the code every viewer downloads, so keep the value in a variable without that prefix\n",
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });
});

describe("http-service set-value, a value already set", () => {
  it.each([
    ["secret", "linear_api_key", "secret", SET_SECRET],
    ["variable", "linear_api_url", "variable", SET_VARIABLE],
  ])(
    "refuses to replace the %s's value without --overwrite, and sends nothing",
    async (kind, name, segment, stored) => {
      const result = await run(["Linear", `--${kind}`, name], piped("new_value\n"), [
        jsonResponse([LINEAR]),
        jsonResponse([stored]),
      ]);

      expect(result).toEqual({
        stdout: "",
        stderr: `${NEWER_NOTICE}the ${kind} ${name} of Linear already has a value: give --overwrite to replace it\n`,
        exitCode: 2,
        requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/${segment}`],
        sent: [],
      });
    },
  );

  it("replaces a variable's value with --overwrite", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_api_url", "--overwrite"],
      piped("https://linear.example.org\n"),
      [
        jsonResponse([LINEAR]),
        jsonResponse([SET_VARIABLE]),
        jsonResponse({ ...SET_VARIABLE, value: "https://linear.example.org" }),
      ],
    );

    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/3/variable`,
      `PUT ${SERVICES_URL}/3/variable/21`,
    ]);
    expect(result.sent).toEqual([{ value: "https://linear.example.org" }]);
  });
});
