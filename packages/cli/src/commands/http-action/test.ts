import { z } from "zod";

import type { EidTranslateResult } from "@metabase/client/domain/eid-translation";
import {
  HttpActionDraft,
  HttpActionParameterValues,
  type HttpActionTestError,
  type HttpActionTestInput,
  type HttpActionTestResponse,
  HttpActionTestRun,
} from "@metabase/client/domain/http-action";
import { ConfigError, FailedResultError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import { isPlainObject } from "@metabase/client/predicates";

import { warn } from "../../output/notice";
import { pluralize } from "../../output/pluralize";
import { itemBytes, renderVerdict, rendersItem, type VerdictFailure } from "../../output/render";
import { printable } from "../../output/table";
import type { RenderOptions } from "../../output/types";
import {
  type CutPart,
  HttpActionTestReport,
  httpActionTestReportView,
} from "../../output/views/http-action";
import { givenValue, readFileFlag } from "../../runtime/input";
import { interruptSignal } from "../../runtime/interrupt";
import { parseYaml } from "../../runtime/yaml";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { NANO_ID_PATTERN } from "../nano-id";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

// An action file also holds the action's name, entity ID and serdes metadata, which a draft leaves out.
const ActionFile = z.object(HttpActionDraft.shape);

const FOUND_STATUS = "ok";

// A longer result value is cut in the summary; --json carries it whole.
const SUMMARY_VALUE_WIDTH = 80;

const CUT_REMEDY = "--max-bytes 0 prints all of it";

const UNCAPPED = 0;

// A JSON body is cut as its JSON text.
function bodyText(part: { body: unknown; content_type: string | null } | undefined): string | null {
  if (part === undefined) {
    return null;
  }
  if (part.content_type === "application/json") {
    return JSON.stringify(part.body);
  }
  return typeof part.body === "string" ? part.body : null;
}

interface CuttablePart {
  path: string;
  textOf: (run: HttpActionTestRun) => string | null;
  cutInto: (report: HttpActionTestReport, cut: CutPart) => HttpActionTestReport;
}

// The service was already called, so a report over --max-bytes is cut rather than dropped. Parts
// are cut in the order they are usually largest, as many as it takes, and those cut share the room
// left as prefixes of one length: enough to show a body's shape. One no longer than that stays whole.
const CUTTABLE_PARTS: readonly CuttablePart[] = [
  {
    path: "response.body",
    textOf: (run) => bodyText(run.response),
    cutInto: (report, cut) =>
      report.response === undefined
        ? report
        : { ...report, response: { ...report.response, body: cut } },
  },
  {
    path: "result",
    textOf: (run) => (run.result === undefined ? null : JSON.stringify(run.result)),
    cutInto: (report, cut) => ({ ...report, result: cut }),
  },
  {
    path: "request.body",
    textOf: (run) => bodyText(run.request),
    cutInto: (report, cut) => ({ ...report, request: { ...report.request, body: cut } }),
  },
];

function cutPart(text: string, length: number): CutPart {
  return {
    cut: { reason: "max_bytes", bytes: Buffer.byteLength(text, "utf8"), remedy: CUT_REMEDY },
    head: text.slice(0, length),
  };
}

interface FittedReport {
  report: HttpActionTestReport;
  cuts: string[];
}

interface PartToCut {
  part: CuttablePart;
  text: string;
}

function withHeads(
  run: HttpActionTestRun,
  parts: readonly PartToCut[],
  length: number,
): HttpActionTestReport {
  const uncut: HttpActionTestReport = run;
  return parts.reduce(
    (report, { part, text }) =>
      text.length <= length ? report : part.cutInto(report, cutPart(text, length)),
    uncut,
  );
}

// What is left once every part is cut to nothing is printed even over the cap: the request line
// and headers, the status, every response header and the error.
function fitToCap(run: HttpActionTestRun, opts: RenderOptions): FittedReport {
  const fits = (report: HttpActionTestReport): boolean =>
    itemBytes(report, httpActionTestReportView, opts) <= opts.maxBytes;
  const toCut: PartToCut[] = [];
  for (const part of CUTTABLE_PARTS) {
    if (fits(withHeads(run, toCut, 0))) {
      break;
    }
    const text = part.textOf(run);
    if (text !== null) {
      toCut.push({ part, text });
    }
  }
  if (toCut.length === 0) {
    return { report: run, cuts: [] };
  }
  const longest = Math.max(...toCut.map(({ text }) => text.length));
  const length = longestFitting(longest, (head) => fits(withHeads(run, toCut, head)));
  const cut = toCut.filter(({ text }) => text.length > length);
  return {
    report: withHeads(run, cut, length),
    cuts: cut.map(({ part, text }) => `${part.path} (${Buffer.byteLength(text, "utf8")} bytes)`),
  };
}

// The largest length up to `max` that `fits`, found by halving; zero when none does.
function longestFitting(max: number, fits: (length: number) => boolean): number {
  let low = 0;
  let high = max;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

function reportOf(run: HttpActionTestRun, opts: RenderOptions): HttpActionTestReport {
  if (opts.maxBytes <= UNCAPPED || !rendersItem(opts)) {
    return run;
  }
  const { report, cuts } = fitToCap(run, opts);
  if (cuts.length > 0) {
    warn(`cut ${cuts.join(", ")} to fit --max-bytes ${opts.maxBytes}; ${CUT_REMEDY}`);
  }
  return report;
}

type TestTarget =
  | { kind: "id"; id: number }
  | { kind: "entity-id"; entityId: string }
  | { kind: "draft"; draft: HttpActionDraft };

function translatedActionId(entityId: string, translated: EidTranslateResult): number {
  const entry = translated.entity_ids[entityId];
  if (entry?.status === FOUND_STATUS && entry.id !== undefined) {
    return entry.id;
  }
  throw new FailedResultError(`no action has the entity ID ${entityId}`);
}

// Read before the client is built, so a wrong flag or file costs no call.
async function targetOf(action: string | undefined, file: string | undefined): Promise<TestTarget> {
  const ref = givenValue(action);
  const path = givenValue(file);
  if (ref !== null && path !== null) {
    throw new ConfigError("a saved action cannot be combined with --file");
  }
  if (ref !== null) {
    return NANO_ID_PATTERN.test(ref)
      ? { kind: "entity-id", entityId: ref }
      : { kind: "id", id: parseId(ref, "action id") };
  }
  if (path === null) {
    throw new ConfigError("give a saved action's id or entity ID, or --file with an action file");
  }
  const draft = parseYaml(await readFileFlag(path, "--file"), ActionFile, { source: path });
  return { kind: "draft", draft };
}

async function readParameters(
  flag: string | undefined,
  file: string | undefined,
): Promise<HttpActionParameterValues | undefined> {
  const raw = givenValue(flag);
  const path = givenValue(file);
  if (raw !== null && path !== null) {
    throw new ConfigError("--params cannot be combined with --params-file");
  }
  if (raw !== null) {
    return parseJson(raw, HttpActionParameterValues, { source: "--params" });
  }
  if (path !== null) {
    const text = await readFileFlag(path, "--params-file");
    return parseJson(text, HttpActionParameterValues, { source: path });
  }
  return undefined;
}

function headerValue(value: string | string[]): string {
  return printable(typeof value === "string" ? value : value.join(", "));
}

function responseLines(response: HttpActionTestResponse | undefined): string[] {
  if (response === undefined) {
    return ["Status: no response arrived"];
  }
  const cut = response.truncated ? " (the body was cut short)" : "";
  return [
    `Status: ${response.status}${cut}`,
    "Response headers:",
    ...Object.entries(response.headers).map(
      ([name, value]) => `  ${printable(name)}: ${headerValue(value)}`,
    ),
  ];
}

function errorLines(error: HttpActionTestError): string[] {
  const condition = error["failure-condition"];
  const matched =
    condition === undefined
      ? []
      : [`Failure condition: failure_when[${condition.index}], path ${printable(condition.path)}`];
  return [`Error: ${error["error-code"]}: ${printable(error.message)}`, ...matched];
}

function summarizedValue(value: unknown): string {
  if (Array.isArray(value)) {
    return pluralize(value.length, "item", "items");
  }
  if (isPlainObject(value)) {
    return pluralize(Object.keys(value).length, "field", "fields");
  }
  const text = printable(JSON.stringify(value));
  return text.length > SUMMARY_VALUE_WIDTH ? `${text.slice(0, SUMMARY_VALUE_WIDTH)}...` : text;
}

function resultLines(result: HttpActionTestRun["result"]): string[] {
  if (result === undefined) {
    return [];
  }
  return [
    "Result:",
    ...Object.entries(result).map(
      ([key, value]) => `  ${printable(key)}: ${summarizedValue(value)}`,
    ),
  ];
}

function failureOf(error: HttpActionTestError): VerdictFailure {
  return () => `HTTP action test failed with ${error["error-code"]}`;
}

function summaryOf(run: HttpActionTestRun): string {
  return [
    `Request: ${run.request.method} ${printable(run.request.url)}`,
    ...responseLines(run.response),
    ...(run.error === undefined ? resultLines(run.result) : errorLines(run.error)),
    "--json prints the request and response bodies and the whole result.",
  ].join("\n");
}

export default defineMetabaseCommand({
  meta: { name: "test", description: "Run an HTTP action once and show the whole exchange" },
  details:
    "Runs a saved HTTP action, by its id or entity ID, or with --file the draft in a local action file (collections/data_actions/<folder>/<name>.yaml), so a draft is checked before an import. A draft sends the file's `type` and its `http_action` or `http_action_provider` map; the rest of the file is ignored. --params, or --params-file, holds the parameter values: a JSON object keyed by parameter slug. It prints the request as sent, the service's response status and headers, and what an app gets: the result, or the error with its code and the `failure_when` condition it matched. --json adds the request and response bodies. Over --max-bytes, the JSON keeps the status, every header and the error, and cuts the response body, then the result, then the request body, as many as it takes, to prefixes of one length that fit, each as `{cut: {reason, bytes, remedy}, head}` with its whole size; a part no longer than that stays whole, and --max-bytes 0 prints all of it. Every run calls the service and counts against its quota: a test skips the action's cache and Metabase's rate limits, and a write really writes. Secret values are masked in all of it. Admins only. A run whose request failed exits 1. Pass `--` before an entity ID that starts with `-`.",
  skills: [{ skill: "http-action", purpose: "size a page, read a failure, check a draft" }],
  requires: ["eidTranslation.translate", "httpAction.test"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    file: {
      type: "string",
      description: "A local action file to test as a draft, instead of a saved action",
    },
    params: {
      type: "string",
      description: "Parameter values, a JSON object keyed by parameter slug",
    },
    "params-file": {
      type: "string",
      description: "Read the parameter values from a JSON file (- for stdin)",
    },
    action: {
      type: "positional",
      required: false,
      description: "Saved HTTP action id or entity ID",
    },
  },
  outputSchema: HttpActionTestReport,
  examples: [
    "mb http-action test 12",
    "mb http-action test --params '{\"first\": 5}' -- gmJAo3dF7QOuWqYl7gmXW",
    "mb http-action test --file collections/data_actions/linear_projects/linearprojects.yaml --params-file params.json --json",
  ],
  async run({ args, ctx, getClient }) {
    const target = await targetOf(args.action, args.file);
    const parameters = await readParameters(args.params, args["params-file"]);
    const client = await getClient();
    let input: HttpActionTestInput;
    if (target.kind === "draft") {
      input = { action: target.draft, parameters };
    } else if (target.kind === "id") {
      input = { action_id: target.id, parameters };
    } else {
      const translated = await client.eidTranslation.translate(
        { entity_ids: { action: [target.entityId] } },
        { signal: interruptSignal },
      );
      input = { action_id: translatedActionId(target.entityId, translated), parameters };
    }
    const run = await client.httpAction.test(input, { signal: interruptSignal });
    const { error } = run;
    renderVerdict(
      {
        item: reportOf(run, ctx),
        view: httpActionTestReportView,
        summaryText: () => summaryOf(run),
        failure: error === undefined ? null : failureOf(error),
      },
      { ...ctx, maxBytes: UNCAPPED },
    );
  },
});
