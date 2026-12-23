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
import { attachTerminalToStdin, pipeIntoStdin, restoreStdin } from "../../runtime/stdin-mock";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: listCommand, HttpServiceListEnvelope } = await import("./list");
const { default: valuesCommand, HttpServiceValueListEnvelope } = await import("./values");
const { default: setValueCommand } = await import("./set-value");
const { default: renameValueCommand } = await import("./rename-value");
const { default: deleteValueCommand } = await import("./delete-value");

const COMMANDS = {
  list: (rawArgs: string[]) => runCommand(listCommand, { rawArgs }),
  values: (rawArgs: string[]) => runCommand(valuesCommand, { rawArgs }),
  "set-value": (rawArgs: string[]) => runCommand(setValueCommand, { rawArgs }),
  "rename-value": (rawArgs: string[]) => runCommand(renameValueCommand, { rawArgs }),
  "delete-value": (rawArgs: string[]) => runCommand(deleteValueCommand, { rawArgs }),
};

const SERVER_URL = "http://mb.example.com";
const SERVICES_URL = `${SERVER_URL}/api/ee/http-service`;
const PAGES_URL = `${SERVER_URL}/data-studio/services/3`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const VALUE_ON_STDIN =
  "the value is read from stdin or from the environment variable --from-env names, so that it never lands in shell history or a process list: pipe it in, or give --from-env <NAME>";

const LINEAR_ID = "912P1K0v8o8pu4tx42FtX";
const CRM_ID = "cRmSeRvIcE0ExAmPlE0x1";

const LINEAR = {
  id: 3,
  entity_id: LINEAR_ID,
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [{ name: "linear_api_key", allowed_hosts: ["https://api.linear.app"] }],
  variables: [{ name: "linear_api_url", default: "https://api.linear.app" }],
  request: { url: "{{variables.linear_api_url}}/graphql" },
  action_count: 2,
  status: "needs-setup",
  status_reasons: [
    "These secrets aren't set: linear_api_key.",
    "Sending the user's identity requires the JWT SSO secret, which isn't set.",
  ],
};

// A custom service that lists no details of the secrets and variables its actions use.
const CRM = {
  ...LINEAR,
  id: 4,
  entity_id: CRM_ID,
  name: "CRM",
  description: null,
  builtin: null,
  secrets: null,
  variables: null,
  request: { url: "https://crm.example.com" },
  action_count: 0,
  status: "ok",
  status_reasons: [],
};

const STORED = {
  service_entity_id: LINEAR_ID,
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const SET_SECRET = {
  ...STORED,
  id: 11,
  name: "linear_api_key",
  allowed_hosts: ["https://api.linear.app"],
  set: true,
};
const SET_VARIABLE = {
  ...STORED,
  id: 21,
  name: "linear_api_url",
  value: "https://linear.example.com",
  set: true,
};

// The names Linear uses while nothing stores them, as the server lists them.
const NOT_SET_SECRET = { name: "linear_api_key", set: false };
const NOT_SET_VARIABLE = { name: "linear_api_url", set: false };

// Puts what the command's stdin holds in place, before the command runs.
type StdinSetup = () => void;

function piped(content: string): StdinSetup {
  return () => pipeIntoStdin(content);
}

function noContent(): Response {
  return new Response(null, { status: 204 });
}

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  requests: string[];
  sent: unknown[];
}

interface RunOptions {
  stdin?: StdinSetup;
  format?: "text" | "json";
}

let home: TempConfigHome;
let previousExitCode: typeof process.exitCode;

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    vi.stubEnv(`MB_${name}`, undefined);
    vi.stubEnv(`METABASE_${name}`, undefined);
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", probeAt(SERVER_MAJOR, { "data-apps": true }), {
    url: SERVER_URL,
    apiKey: "secret-key",
  });
});

afterEach(() => {
  restoreStdin();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  home.cleanup();
  process.exitCode = previousExitCode;
});

// `args` is the command line after the command's name, split at each space.
async function run(
  command: keyof typeof COMMANDS,
  args: string,
  script: FetchScript = [],
  { stdin = piped("x\n"), format = "text" }: RunOptions = {},
): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  stdin();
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
    await COMMANDS[command](["--format", format, ...args.split(" ").filter(Boolean)]);
  } finally {
    vi.restoreAllMocks();
  }
  return {
    stdout,
    stderr,
    exitCode: typeof process.exitCode === "number" ? process.exitCode : 0,
    requests: capture.calls.map((call) => `${call.method} ${call.url}`),
    sent: capture.calls.flatMap((call) =>
      typeof call.body === "string"
        ? [parseJson(call.body, z.unknown(), { source: "request" })]
        : [],
    ),
  };
}

function printed(stdout: string): unknown {
  return parseJson(stdout, z.unknown(), { source: "stdout" });
}

describe("http-service list", () => {
  it("lists each service with whether Metabase ships it, its status, why it needs setup and how many actions call it", async () => {
    const result = await run("list", "", [jsonResponse([CRM, LINEAR])], { format: "json" });

    expect({
      ...result,
      stdout: parseJson(result.stdout, HttpServiceListEnvelope, { source: "stdout" }),
    }).toEqual({
      stdout: {
        data: [
          {
            id: 4,
            entity_id: CRM_ID,
            name: "CRM",
            description: null,
            builtin: null,
            status: "ok",
            status_reasons: [],
            action_count: 0,
          },
          {
            id: 3,
            entity_id: LINEAR_ID,
            name: "Linear",
            description: "Linear's GraphQL API, called with a personal API key",
            builtin: "linear",
            status: "needs-setup",
            status_reasons: LINEAR.status_reasons,
            action_count: 2,
          },
        ],
        returned: 2,
        offset: 0,
        total: 2,
        has_more: false,
        next_offset: null,
      },
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [`GET ${SERVICES_URL}`],
      sent: [],
    });
  });

  it("prints whether Metabase ships each service, and why one needs setup after its status, in the text format", async () => {
    const result = await run("list", "", [jsonResponse([CRM, LINEAR])]);

    expect(result.stdout).toBe(
      [
        "┌────┬───────────────────────┬────────┬──────────┬─────────────┬─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┬─────────┐",
        "│ ID │ Entity ID             │ Name   │ Type     │ Status      │ Reasons                                                                                                             │ Actions │",
        "├────┼───────────────────────┼────────┼──────────┼─────────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼─────────┤",
        "│ 4  │ cRmSeRvIcE0ExAmPlE0x1 │ CRM    │ Custom   │ ok          │                                                                                                                     │ 0       │",
        "├────┼───────────────────────┼────────┼──────────┼─────────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼─────────┤",
        "│ 3  │ 912P1K0v8o8pu4tx42FtX │ Linear │ Built-in │ needs-setup │ These secrets aren't set: linear_api_key. Sending the user's identity requires the JWT SSO secret, which isn't set. │ 2       │",
        "└────┴───────────────────────┴────────┴──────────┴─────────────┴─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┴─────────┘",
        "",
      ].join("\n"),
    );
  });
});

const LINEAR_VALUE_REQUESTS = [
  `GET ${SERVICES_URL}`,
  `GET ${SERVICES_URL}/3/secret`,
  `GET ${SERVICES_URL}/3/variable`,
];

describe("http-service values", () => {
  it("lists each secret, then each variable, with its kind, its Data Studio page, and why the service needs setup", async () => {
    const adminSecret = {
      ...SET_SECRET,
      id: 12,
      name: "linear_admin_key",
      allowed_hosts: ["https://admin.linear.app"],
    };

    const result = await run(
      "values",
      "Linear",
      [
        jsonResponse([LINEAR, CRM]),
        jsonResponse([adminSecret, { name: "Linear_Api_Key", set: false }, NOT_SET_SECRET]),
        jsonResponse([SET_VARIABLE, { name: "linear_team", set: false }]),
      ],
      { format: "json" },
    );

    expect({
      ...result,
      stdout: parseJson(result.stdout, HttpServiceValueListEnvelope, { source: "stdout" }),
    }).toEqual({
      stdout: {
        data: [
          {
            kind: "secret",
            name: "linear_admin_key",
            set: true,
            allowed_hosts: ["https://admin.linear.app"],
            default: null,
            url: `${PAGES_URL}/secrets/12`,
          },
          {
            kind: "secret",
            name: "Linear_Api_Key",
            set: false,
            allowed_hosts: [],
            default: null,
            url: `${PAGES_URL}/secrets/new?name=Linear_Api_Key`,
          },
          {
            kind: "secret",
            name: "linear_api_key",
            set: false,
            allowed_hosts: ["https://api.linear.app"],
            default: null,
            url: `${PAGES_URL}/secrets/new?name=linear_api_key`,
          },
          {
            kind: "variable",
            name: "linear_api_url",
            set: true,
            allowed_hosts: null,
            default: "https://api.linear.app",
            url: `${PAGES_URL}/variables/21`,
          },
          {
            kind: "variable",
            name: "linear_team",
            set: false,
            allowed_hosts: null,
            default: null,
            url: `${PAGES_URL}/variables/new?name=linear_team`,
          },
        ],
        returned: 5,
        offset: 0,
        total: 5,
        has_more: false,
        next_offset: null,
        status: "needs-setup",
        status_reasons: LINEAR.status_reasons,
      },
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: LINEAR_VALUE_REQUESTS,
      sent: [],
    });
  });

  it("prints a table of the values, then why the service needs setup, in the text format", async () => {
    const result = await run("values", "Linear", [
      jsonResponse([LINEAR]),
      jsonResponse([NOT_SET_SECRET]),
      jsonResponse([]),
    ]);

    expect(result.stdout).toBe(
      [
        "┌────────┬────────────────┬───────┬────────────────────────┬─────────┬──────────────────────────────────────────────────────────────────────────────┐",
        "│ Kind   │ Name           │ Set   │ Allowed origins        │ Default │ Page                                                                         │",
        "├────────┼────────────────┼───────┼────────────────────────┼─────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ secret │ linear_api_key │ false │ https://api.linear.app │         │ http://mb.example.com/data-studio/services/3/secrets/new?name=linear_api_key │",
        "└────────┴────────────────┴───────┴────────────────────────┴─────────┴──────────────────────────────────────────────────────────────────────────────┘",
        "Linear needs setup on this instance. These secrets aren't set: linear_api_key. Sending the user's identity requires the JWT SSO secret, which isn't set.",
        "",
      ].join("\n"),
    );
  });

  it("says a service that needs nothing more is set up, in the text format", async () => {
    const result = await run("values", "CRM", [
      jsonResponse([LINEAR, CRM]),
      jsonResponse([]),
      jsonResponse([]),
    ]);

    expect(result).toEqual({
      stdout: "(no results)\nCRM is set up on this instance.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/4/secret`,
        `GET ${SERVICES_URL}/4/variable`,
      ],
      sent: [],
    });
  });
});

describe("the service a command names", () => {
  it.each([LINEAR_ID, "LINEAR", "3"])(
    "finds Linear by %s: its entity ID, its name ignoring case, or its id",
    async (ref) => {
      const result = await run("values", ref, [
        jsonResponse([LINEAR, CRM]),
        jsonResponse([]),
        jsonResponse([]),
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.requests).toEqual(LINEAR_VALUE_REQUESTS);
    },
  );

  it("refuses a service no id, entity ID or name matches", async () => {
    const result = await run("values", "Slack", [jsonResponse([LINEAR, CRM])]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}no service has the id, entity ID or name "Slack"; mb http-service list lists them\n`,
      exitCode: 1,
      requests: [`GET ${SERVICES_URL}`],
      sent: [],
    });
  });

  it("refuses a reference that names two services, one by its id and one by its name", async () => {
    const result = await run("set-value", "3 --secret crm_api_token", [
      jsonResponse([LINEAR, { ...CRM, name: "3" }]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}"3" names more than one service: Linear (id 3, entity ID ${LINEAR_ID}), 3 (id 4, entity ID ${CRM_ID}); give its entity ID\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`],
      sent: [],
    });
  });
});

describe("http-service set-value", () => {
  it("creates a secret with POST for a name the service uses, the stdin value without its newline, and the origins its service lists", async () => {
    const result = await run(
      "set-value",
      "Linear --secret linear_api_key",
      [jsonResponse([LINEAR]), jsonResponse([NOT_SET_SECRET]), jsonResponse(SET_SECRET)],
      { stdin: piped("lin_api_x\n") },
    );

    expect(result).toEqual({
      stdout: "Set the secret linear_api_key of Linear, sent only to https://api.linear.app.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `POST ${SERVICES_URL}/3/secret`,
      ],
      sent: [
        { name: "linear_api_key", value: "lin_api_x", allowed_hosts: ["https://api.linear.app"] },
      ],
    });
  });

  it("prints the secret it set, never its value, in the JSON format", async () => {
    const result = await run(
      "set-value",
      "Linear --secret linear_api_key",
      [jsonResponse([LINEAR]), jsonResponse([NOT_SET_SECRET]), jsonResponse(SET_SECRET)],
      { stdin: piped("lin_api_x\n"), format: "json" },
    );

    expect({ ...result, stdout: printed(result.stdout) }).toEqual({
      stdout: {
        kind: "secret",
        name: "linear_api_key",
        set: true,
        allowed_hosts: ["https://api.linear.app"],
        default: null,
        url: `${PAGES_URL}/secrets/11`,
      },
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `POST ${SERVICES_URL}/3/secret`,
      ],
      sent: [
        { name: "linear_api_key", value: "lin_api_x", allowed_hosts: ["https://api.linear.app"] },
      ],
    });
  });

  it.each([
    ["the secret's own over those its service lists", "", ["https://linear.internal.example.com"]],
    [
      "the --allowed-host ones over the secret's own",
      "--allowed-host https://a.example.com,https://b.example.com:8443",
      ["https://a.example.com", "https://b.example.com:8443"],
    ],
  ])("updates the stored secret with PUT, sending %s", async (_, flags, origins) => {
    const stored = { ...SET_SECRET, allowed_hosts: ["https://linear.internal.example.com"] };

    const result = await run(
      "set-value",
      `Linear --secret linear_api_key --overwrite ${flags}`,
      [jsonResponse([LINEAR]), jsonResponse([stored]), jsonResponse(stored)],
      { stdin: piped("lin_api_y") },
    );

    expect(result).toEqual({
      stdout:
        "Set the secret linear_api_key of Linear, sent only to https://linear.internal.example.com.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `PUT ${SERVICES_URL}/3/secret/11`,
      ],
      sent: [{ value: "lin_api_y", allowed_hosts: origins }],
    });
  });

  it("asks for --allowed-host when neither the secret nor its service has origins, and sends nothing", async () => {
    const result = await run("set-value", "CRM --secret crm_api_token", [
      jsonResponse([LINEAR, CRM]),
      jsonResponse([{ name: "crm_api_token", set: false }]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}the secret crm_api_token of CRM allows no origin yet, and its service lists none for it: give the origins it may be sent to with --allowed-host <origin>[,<origin>...]\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/4/secret`],
      sent: [],
    });
  });

  it("creates a secret of a service that lists no origins with the --allowed-host ones, the value without its CRLF", async () => {
    const created = {
      ...SET_SECRET,
      id: 12,
      service_entity_id: CRM_ID,
      name: "crm_api_token",
      allowed_hosts: ["https://crm.example.com"],
    };

    const result = await run(
      "set-value",
      `${CRM_ID} --secret crm_api_token --allowed-host https://crm.example.com`,
      [
        jsonResponse([LINEAR, CRM]),
        jsonResponse([{ name: "crm_api_token", set: false }]),
        jsonResponse(created),
      ],
      { stdin: piped("crm_x\r\n") },
    );

    expect(result).toEqual({
      stdout: "Set the secret crm_api_token of CRM, sent only to https://crm.example.com.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/4/secret`,
        `POST ${SERVICES_URL}/4/secret`,
      ],
      sent: [{ name: "crm_api_token", value: "crm_x", allowed_hosts: ["https://crm.example.com"] }],
    });
  });

  it.each([
    ["secret", "linear_key", "linear_api_key", SET_SECRET, "https://api.linear.app"],
    ["variable", "linear_org", "linear_api_url", SET_VARIABLE, null],
  ])(
    "creates a %s under a name nothing uses yet, warning with the names the service has",
    async (kind, name, listed, stored, origin) => {
      const flags = origin === null ? "" : `--allowed-host ${origin}`;
      const sentOrigins = origin === null ? {} : { allowed_hosts: [origin] };

      const result = await run(
        "set-value",
        `Linear --${kind} ${name} ${flags}`,
        [
          jsonResponse([LINEAR]),
          jsonResponse([stored]),
          jsonResponse({ ...stored, ...sentOrigins, id: 13, name, set: true }),
        ],
        { stdin: piped("new_value\n") },
      );

      expect(result).toEqual({
        stdout: `Set the ${kind} ${name} of Linear${origin === null ? "" : `, sent only to ${origin}`}.\n`,
        stderr: `${NEWER_NOTICE}nothing in Linear uses the ${kind} ${name} yet; its ${kind}s: ${listed}\n`,
        exitCode: 0,
        requests: [
          `GET ${SERVICES_URL}`,
          `GET ${SERVICES_URL}/3/${kind}`,
          `POST ${SERVICES_URL}/3/${kind}`,
        ],
        sent: [{ name, value: "new_value", ...sentOrigins }],
      });
    },
  );

  it("creates a variable with POST for a name the service uses, with the stdin value", async () => {
    const result = await run(
      "set-value",
      "3 --variable linear_api_url",
      [jsonResponse([LINEAR]), jsonResponse([NOT_SET_VARIABLE]), jsonResponse(SET_VARIABLE)],
      { stdin: piped("https://linear.example.com\n") },
    );

    expect(result).toEqual({
      stdout: "Set the variable linear_api_url of Linear.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `POST ${SERVICES_URL}/3/variable`,
      ],
      sent: [{ name: "linear_api_url", value: "https://linear.example.com" }],
    });
  });

  it("sets the value of the environment variable --from-env names, without reading stdin", async () => {
    vi.stubEnv("LINEAR_SERVICE_TOKEN", "lin_api_env");

    const result = await run(
      "set-value",
      "Linear --secret linear_api_key --from-env LINEAR_SERVICE_TOKEN",
      [jsonResponse([LINEAR]), jsonResponse([NOT_SET_SECRET]), jsonResponse(SET_SECRET)],
      { stdin: attachTerminalToStdin },
    );

    expect(result).toEqual({
      stdout: "Set the secret linear_api_key of Linear, sent only to https://api.linear.app.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `POST ${SERVICES_URL}/3/secret`,
      ],
      sent: [
        { name: "linear_api_key", value: "lin_api_env", allowed_hosts: ["https://api.linear.app"] },
      ],
    });
  });

  it.each([
    ["secret", "linear_api_key", SET_SECRET],
    ["variable", "linear_api_url", SET_VARIABLE],
  ])(
    "refuses to replace the %s's value without --overwrite, and sends nothing",
    async (kind, name, stored) => {
      const result = await run("set-value", `Linear --${kind} ${name}`, [
        jsonResponse([LINEAR]),
        jsonResponse([stored]),
      ]);

      expect(result).toEqual({
        stdout: "",
        stderr: `${NEWER_NOTICE}the ${kind} ${name} of Linear already has a value: give --overwrite to replace it\n`,
        exitCode: 2,
        requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/${kind}`],
        sent: [],
      });
    },
  );

  it("replaces a variable's value with --overwrite", async () => {
    const result = await run(
      "set-value",
      "Linear --variable linear_api_url --overwrite",
      [
        jsonResponse([LINEAR]),
        jsonResponse([SET_VARIABLE]),
        jsonResponse({ ...SET_VARIABLE, value: "https://linear.example.org" }),
      ],
      { stdin: piped("https://linear.example.org\n") },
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
      sent: [{ value: "https://linear.example.org" }],
    });
  });
});

describe("http-service rename-value", () => {
  const misnamed = { ...SET_SECRET, id: 12, name: "linear_key" };
  const usedName = { name: "linear_api_key", set: false };

  it("renames a stored secret with PUT, sending only its new name", async () => {
    const result = await run("rename-value", "Linear --secret linear_key --to linear_api_key", [
      jsonResponse([LINEAR]),
      jsonResponse([misnamed, usedName]),
      jsonResponse({ ...misnamed, name: "linear_api_key" }),
    ]);

    expect(result).toEqual({
      stdout: "Renamed the secret linear_key of Linear to linear_api_key.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `PUT ${SERVICES_URL}/3/secret/12`,
      ],
      sent: [{ name: "linear_api_key" }],
    });
  });

  it("renames a stored variable and prints it, never its value, in the JSON format", async () => {
    const stored = { ...SET_VARIABLE, name: "linear_url" };

    const result = await run(
      "rename-value",
      "Linear --variable linear_url --to linear_api_url",
      [
        jsonResponse([LINEAR]),
        jsonResponse([stored, { name: "linear_api_url", set: false }]),
        jsonResponse(SET_VARIABLE),
      ],
      { format: "json" },
    );

    expect({ ...result, stdout: printed(result.stdout) }).toEqual({
      stdout: {
        kind: "variable",
        name: "linear_api_url",
        set: true,
        allowed_hosts: null,
        default: "https://api.linear.app",
        url: `${PAGES_URL}/variables/21`,
      },
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `PUT ${SERVICES_URL}/3/variable/21`,
      ],
      sent: [{ name: "linear_api_url" }],
    });
  });

  it.each([
    [
      "linear_api_key",
      "the secret linear_api_key of Linear isn't set, so nothing stores it yet: mb http-service set-value sets it",
    ],
    [
      "linear_kye",
      "Linear has no secret named linear_kye; its secrets: linear_key, linear_api_key",
    ],
  ])("refuses to rename %s, which nothing stores", async (name, message) => {
    const result = await run("rename-value", `Linear --secret ${name} --to linear_token`, [
      jsonResponse([LINEAR]),
      jsonResponse([misnamed, usedName]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}${message}\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/secret`],
      sent: [],
    });
  });
});

describe("http-service delete-value", () => {
  it("deletes a stored secret by its id once --yes confirms it", async () => {
    const result = await run("delete-value", "Linear --secret linear_api_key --yes", [
      jsonResponse([LINEAR]),
      jsonResponse([SET_SECRET]),
      noContent(),
    ]);

    expect(result).toEqual({
      stdout: "Deleted the secret linear_api_key of Linear.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `DELETE ${SERVICES_URL}/3/secret/11`,
      ],
      sent: [],
    });
  });

  it("deletes a stored variable and prints the outcome in the JSON format", async () => {
    const result = await run(
      "delete-value",
      "Linear --variable linear_api_url --yes",
      [jsonResponse([LINEAR]), jsonResponse([SET_VARIABLE]), noContent()],
      { format: "json" },
    );

    expect({ ...result, stdout: printed(result.stdout) }).toEqual({
      stdout: { id: 21, deleted: true, aborted: false },
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `DELETE ${SERVICES_URL}/3/variable/21`,
      ],
      sent: [],
    });
  });

  it("refuses without --yes off a terminal, naming what it would delete, and deletes nothing", async () => {
    const result = await run("delete-value", "Linear --secret linear_api_key", [
      jsonResponse([LINEAR]),
      jsonResponse([SET_SECRET]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}refusing to delete the secret linear_api_key of Linear without confirmation — pass --yes to proceed non-interactively\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/secret`],
      sent: [],
    });
  });

  it("refuses a name nothing stores, with no stored variable to delete", async () => {
    const result = await run("delete-value", "Linear --variable linear_api_url --yes", [
      jsonResponse([LINEAR]),
      jsonResponse([{ name: "linear_api_url", set: false }]),
    ]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}the variable linear_api_url of Linear isn't set, so nothing stores it yet: mb http-service set-value sets it\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/variable`],
      sent: [],
    });
  });
});

interface Refusal {
  command: keyof typeof COMMANDS;
  args: string;
  message: string;
  stdin?: StdinSetup;
  env?: [name: string, value: string | undefined];
}

const NAME_RULE = "must start with a letter and hold only letters, digits and underscores";

const REFUSALS: Refusal[] = [
  {
    command: "set-value",
    args: "Linear --secret linear_api_key lin_api_x",
    message: VALUE_ON_STDIN,
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key --value lin_api_x",
    message: VALUE_ON_STDIN,
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key",
    stdin: attachTerminalToStdin,
    message: `stdin is a terminal; ${VALUE_ON_STDIN}`,
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key",
    stdin: piped("\n"),
    message: "stdin held no value: pipe the value in",
  },
  {
    command: "set-value",
    args: `Linear --secret linear_api_key --api-key - --url ${SERVER_URL}`,
    stdin: piped("mb_key_on_stdin"),
    message: "stdin is already used by --api-key -; pass the value with --from-env <NAME>",
  },
  {
    command: "set-value",
    args: "Linear --secret linear-api-key",
    message: `--secret ${NAME_RULE}`,
  },
  { command: "set-value", args: "Linear", message: "give --secret <name> or --variable <name>" },
  {
    command: "set-value",
    args: "Linear --secret a --variable b",
    message: "--secret cannot be combined with --variable",
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key --allowed-host https://api.linear.app/graphql",
    message:
      "--allowed-host https://api.linear.app/graphql must be an origin, scheme://host[:port], with scheme http or https and no path",
  },
  {
    command: "set-value",
    args: "Linear --variable linear_api_url --allowed-host https://api.linear.app",
    message: "--allowed-host applies to a --secret only",
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key --from-env LINEAR_TOKEN",
    env: ["LINEAR_TOKEN", undefined],
    message: "the environment variable LINEAR_TOKEN isn't set",
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key --from-env LINEAR_TOKEN",
    env: ["LINEAR_TOKEN", " \n"],
    message: "the environment variable LINEAR_TOKEN is blank",
  },
  {
    command: "set-value",
    args: "Linear --secret linear_api_key --from-env DATA_APP_PUBLIC_LINEAR_TOKEN",
    env: ["DATA_APP_PUBLIC_LINEAR_TOKEN", "lin_api_env"],
    message:
      "--from-env DATA_APP_PUBLIC_LINEAR_TOKEN: a data app's build puts each DATA_APP_PUBLIC_ variable in the code every viewer downloads, so keep the value in a variable without that prefix",
  },
  {
    command: "rename-value",
    args: "Linear --secret linear_key",
    message: "give the new name with --to <name>",
  },
  {
    command: "rename-value",
    args: "Linear --secret linear_key --to linear.key",
    message: `--to ${NAME_RULE}`,
  },
  {
    command: "delete-value",
    args: "Linear --variable 1st_url",
    message: `--variable ${NAME_RULE}`,
  },
];

describe("what the value commands refuse before reading the value or calling Metabase", () => {
  it.each(REFUSALS)("$command refuses $args", async ({ command, args, message, stdin, env }) => {
    if (env !== undefined) {
      vi.stubEnv(...env);
    }

    const result = await run(command, args, [], stdin === undefined ? {} : { stdin });

    expect(result).toEqual({
      stdout: "",
      stderr: `${message}\n`,
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });
});
