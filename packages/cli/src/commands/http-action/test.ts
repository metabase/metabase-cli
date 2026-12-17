import { z } from "zod";

import type { EidTranslateResult } from "@metabase/client/domain/eid-translation";
import {
  HttpActionDraft,
  HttpActionParameterValues,
  type HttpActionTestError,
  type HttpActionTestInput,
  type HttpActionTestRequest,
  type HttpActionTestResponse,
  type HttpActionTestRun,
} from "@metabase/client/domain/http-action";
import { ConfigError, FailedResultError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import { isPlainObject } from "@metabase/client/predicates";

import { longestFitting } from "../../output/cap";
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
function bodyText(part: HttpActionTestRequest | HttpActionTestResponse | undefined): string | null {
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
  text: string;
  cutInto: (report: HttpActionTestReport, cut: CutPart) => HttpActionTestReport;
}

// In the order they are cut, the one usually largest first.
function cuttableParts(run: HttpActionTestRun): CuttablePart[] {
  const result = run.result === undefined ? null : JSON.stringify(run.result);
  const parts = [
    {
      path: "response.body",
      text: bodyText(run.response),
      cutInto: (report: HttpActionTestReport, cut: CutPart) =>
        report.response === undefined
          ? report
          : { ...report, response: { ...report.response, body: cut } },
    },
    {
      path: "result",
      text: result,
      cutInto: (report: HttpActionTestReport, cut: CutPart) => ({ ...report, result: cut }),
    },
    {
      path: "request.body",
      text: bodyText(run.request),
      cutInto: (report: HttpActionTestReport, cut: CutPart) => ({
        ...report,
        request: { ...report.request, body: cut },
      }),
    },
  ];
  return parts.flatMap(({ text, ...part }) => (text === null ? [] : [{ ...part, text }]));
}

function withHeads(
  run: HttpActionTestRun,
  parts: readonly CuttablePart[],
  length: number,
): HttpActionTestReport {
  return parts.reduce<HttpActionTestReport>(
    (report, part) =>
      part.text.length <= length
        ? report
        : part.cutInto(report, {
            cut: {
              reason: "max_bytes",
              bytes: Buffer.byteLength(part.text, "utf8"),
              remedy: CUT_REMEDY,
            },
            head: part.text.slice(0, length),
          }),
    run,
  );
}

// The service was already called, so a report over --max-bytes is cut rather than dropped: as few
// parts as it takes, in order, each to a prefix of one shared length, enough to show a body's shape;
// a part no longer than that stays whole. With every part cut to nothing, the request line and
// headers, the status, every response header and the error print even over the cap.
function reportOf(run: HttpActionTestRun, opts: RenderOptions): HttpActionTestReport {
  if (opts.maxBytes <= UNCAPPED || !rendersItem(opts)) {
    return run;
  }
  const fits = (report: HttpActionTestReport): boolean =>
    itemBytes(report, httpActionTestReportView, opts) <= opts.maxBytes;
  const parts = cuttableParts(run);
  let count = 0;
  while (count < parts.length && !fits(withHeads(run, parts.slice(0, count), 0))) {
    count += 1;
  }
  const toCut = parts.slice(0, count);
  const longest = Math.max(0, ...toCut.map(({ text }) => text.length));
  const length = longestFitting(longest, (head) => fits(withHeads(run, toCut, head)));
  const cut = toCut.filter(({ text }) => text.length > length);
  if (cut.length > 0) {
    const sizes = cut.map(({ path, text }) => `${path} (${Buffer.byteLength(text, "utf8")} bytes)`);
    warn(`cut ${sizes.join(", ")} to fit --max-bytes ${opts.maxBytes}; ${CUT_REMEDY}`);
  }
  return withHeads(run, cut, length);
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
async function targetOf(
  action: string | undefined,
  file: string | undefined,
  stdinHoldsApiKey: boolean,
): Promise<TestTarget> {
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
  const text = await readFileFlag(path, "--file", stdinHoldsApiKey);
  return { kind: "draft", draft: parseYaml(text, ActionFile, { source: path }) };
}

async function readParameters(
  flag: string | undefined,
  file: string | undefined,
  stdinHoldsApiKey: boolean,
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
    const text = await readFileFlag(path, "--params-file", stdinHoldsApiKey);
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
    "Runs a saved HTTP action, by its id or entity ID, or with --file the draft in a local action file (collections/data_actions/<folder>/<name>.yaml), so a draft is checked before an import. A draft sends the file's `type` and its `http_action` map, which names the service the action calls; the rest of the file is ignored. --params, or --params-file, holds the parameter values: a JSON object keyed by parameter slug. Under `--api-key -` stdin holds the key, so --file and --params-file refuse `-` and a path that opens stdin. It prints the request as sent, the service's response status and headers, and what an app gets: the result, or the error with its code and the `failure_when` condition it matched. --json adds the request and response bodies. Over --max-bytes, the JSON keeps the status, every header and the error, and cuts the response body, then the result, then the request body, as many as it takes, to prefixes of one length that fit, each as `{cut: {reason, bytes, remedy}, head}` with its whole size; a part no longer than that stays whole, and --max-bytes 0 prints all of it. Every run calls the service and counts against its quota: a test skips the action's cache and Metabase's rate limits, and a write really writes. Secret values are masked in all of it. Admins only. A run whose request failed exits 1. Pass `--` before an entity ID that starts with `-`.",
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
    "mb http-action test --file collections/data_actions/linear/linearprojects.yaml --params-file params.json --json",
  ],
  async run({ args, ctx, getClient }) {
    const target = await targetOf(args.action, args.file, ctx.stdinHoldsApiKey);
    const parameters = await readParameters(args.params, args["params-file"], ctx.stdinHoldsApiKey);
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
