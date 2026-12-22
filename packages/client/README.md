# @metabase/client

The Metabase API client behind [`@metabase/cli`](https://github.com/metabase/metabase-cli#readme).
It owns the HTTP boundary, a Zod schema per Metabase resource, the OAuth login flow, and the server
version model.

Install it with its `zod` peer: `npm install @metabase/client zod`. `@metabase/cli` does not install
it: the CLI consumes the client from source and inlines it at build time via tsdown's `noExternal`,
so the published CLI has no runtime dependency on it.

`tsdown` here emits one ESM module and one declaration file per `exports` entry into `dist/`, and the
map names those rather than the source. Installing the packed tarball therefore gets JavaScript Node
can load and declarations `moduleResolution: node16` can follow, with no `@types/node` required.

## Dependency budget

The one runtime dependency is `zod`, and it is a **peer** dependency: every schema on this surface is a zod schema, so the consumer's zod is part of the contract and a resolver must be told to reconcile the two rather than left free to add a second copy. A production module under `src/` imports nothing beyond it and `node:` builtins; test files may reach the root devDependencies.

The package is also free of process I/O: it does not touch `process` at all — no filesystem access,
no subprocesses, no writes to the process streams, no `process.exit`, no signal handlers, no
interactive prompting. Cancellation, credential storage, prompting, and rendering belong to the host
application. `../../CLAUDE.md` carries this abstention and the package's internal layering — one
module per cross-cutting boundary — along with the reasoning behind each.

That abstention extends to the process TLS trust store, and it is a behavioural difference worth
knowing about. Node trusts only its bundled Mozilla CA list unless told otherwise, so a Metabase
served behind a corporate proxy or a local development CA fails certificate verification. The CLI
merges the OS trust store into Node's defaults at startup; an embedder of this package gets no such
merge, because a library must not reconfigure its host's trust store. Run the host process with
`NODE_USE_SYSTEM_CA=1`, pass `NODE_EXTRA_CA_CERTS=<pem>`, or call `tls.setDefaultCACertificates()`
yourself if you need the same reach.

## Authentication

A `Credential` is either an API key or an OAuth grant, and a client takes one at construction. An API
key is the shortest path: mint one in Metabase under Settings → Authentication → API keys, and hand
it over as an `ApiKeyCredential`.

```ts
import { createClient } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const me = await mb.user.current();
console.log(me.email, me.is_superuser);
```

`userAgent` is required and is the caller's whole string — the client never prefixes, wraps or composes
it, so what an application declares is what Metabase sees on the wire.

OAuth authenticates as a person rather than as a service account. `oauthLogin` runs the
authorization-code flow with PKCE against a loopback redirect: `openBrowser` and `onAuthorizeUrl` are
the caller's, so the client never decides how a URL reaches a user, and `clientName` is what dynamic
client registration persists on the user's Metabase. Access tokens expire and refresh tokens rotate,
so a long-lived client passes `refreshCredential` and keeps the newest grant.

Binding a loopback listener and waiting on a browser is not something a harness can drive unattended,
so the block below is fenced `illustrative`: the extractor compiles it and stops there.

```ts illustrative
import { createClient, oauthLogin, refreshOAuthCredential } from "@metabase/client";

const baseUrl = "https://metabase.example.com";
const userAgent = "my-app/1.0.0";

let credential = await oauthLogin(
  { baseUrl, userAgent, clientName: "My App" },
  {
    openBrowser: async () => false,
    onAuthorizeUrl: (url) => console.log(`Authorize this app at ${url}`),
    now: () => Date.now(),
  },
);

const mb = createClient(
  { url: baseUrl, credential },
  {
    userAgent,
    refreshCredential: async () => {
      credential = await refreshOAuthCredential(baseUrl, credential, Date.now(), userAgent);
      return credential;
    },
  },
);
```

`revokeOAuthCredential(baseUrl, credential, userAgent)` ends the grant server-side, and answers
whether the server advertised a revocation endpoint at all.

A client also takes two credentials a caller never persists, for bringing up a fresh instance before any API key exists. `{ kind: "anonymous" }` sends no credential at all, which is enough for `mb.health.get()`, `mb.session.settings()` (the public settings only, among them `has-user-setup` and `setup-token`), `mb.setup.create(…)` and `mb.session.create({ username, password })`. `{ kind: "session", sessionId }` sends the id `setup.create` or `session.create` answered as `X-Metabase-Session`, so the admin it belongs to can mint the API key the long-lived client keeps. A session is never refreshed: once it expires, a call fails with an `HttpError` of kind `auth`. `ClientCredentials.credential` is a `TransportCredential`, the union of `Credential` and these two (`SessionCredential`, `AnonymousCredential`); `Credential`, what `refreshCredential` answers, is an API key or an OAuth grant.

`mb.health.get()` answers the server's `Health` without retrying: `status` is `ok` once it has booted, `initializing` with a `progress` between 0 and 1 while it boots, or a sentence naming why it cannot reach its app database. A 503 carrying that body is answered rather than thrown, so a caller polling a booting server reads each step.

## Usage

`createClient` is the entry point, and what it returns carries one namespace per Metabase resource —
each named after what Metabase calls the thing — reached as `mb.<resource>.<method>(…)`. Path
parameters come first, then Metabase's own field names, then the transport options.

```ts
import { createClient } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const card = await mb.card.get(42);
console.log(card.id, card.name, card.type);
```

Every resource method is a `requestParsed(schema, path, opts)` call against a `domain/` schema, so a
response is a typed value or a throw from the error taxonomy below; `### Endpoints the client does not
model` reaches that method directly, for a path no namespace covers.

### Paging a list endpoint

Metabase list endpoints come in two shapes and the difference is per-endpoint, not uniform — check
the one you are calling before assuming either. `/api/card` is a bare array; `/api/database` and
`/api/collection/{id}/items` wrap their rows in `{ data, total }`.

A method over an endpoint that answers in one response returns a `ListResult<T>` — `{ data, total }`
whichever shape the endpoint sent, with `total` the server's own count where it reports one and
`null` where the rows in hand are all there are.

```ts
import { createClient } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const cards = await mb.card.list({ f: "mine" });
console.log(cards.data.length, cards.total);
```

A resource method whose endpoint pages answers an `AsyncIterable<Page<T>>` — `mb.collection.itemPages`,
`mb.transform.runPages`, `mb.transform.runSummaryPages`, `mb.dependency.unreferencedPages`,
`mb.dependency.breakingPages` and `mb.task.runPages` are the six — requesting `limit`/`offset` pages and yielding a `Page<T>`
(`{ items: T[], total: number | null }`) per request, so the server's count reaches you instead of
being spent on loop control.

```ts
import { createClient } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

for await (const page of mb.collection.itemPages("root")) {
  for (const item of page.items) {
    console.log(item.id, item.name, page.total);
  }
}
```

The walk behind them is `paginatePages` at `@metabase/client/paginate`, for an endpoint no resource
method covers. It requires one that both wraps its rows and honors `offset`: pointed at a bare array
it throws `ResponseShapeError`, and at an endpoint that ignores `offset` it throws the same
rather than looping forever.

### Writing

A write method takes Metabase's own field names, described by the `<Resource>CreateInput` or
`<Resource>UpdateInput` schema sitting in the same `domain/` module as the resource. `create` answers
the full created resource, `update` patches only the fields its body carries, and `archive` is the
soft-delete Metabase models as an update rather than as its own endpoint.

```ts
import { createClient, type CardCreateInput } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const body: CardCreateInput = {
  name: "Orders per month",
  type: "question",
  display: "line",
  visualization_settings: {},
  collection_id: 4,
  dataset_query: {
    "lib/type": "mbql/query",
    database: 1,
    stages: [
      {
        "lib/type": "mbql.stage/mbql",
        "source-table": 7,
        aggregation: [["count", {}]],
        breakout: [["field", { "temporal-unit": "month" }, 22]],
      },
    ],
  },
};

const card = await mb.card.create(body);
await mb.card.update(card.id, { description: "Order count, grouped by month." });
await mb.card.archive(card.id);
```

A write is sent once: the transport retries GET/HEAD/OPTIONS on a network failure, a timeout or a retryable status code, and never resends any other method, since a write whose answer was lost may have landed. Where the endpoint behind a write genuinely tolerates a resend, say so with `idempotent: true` in the trailing options. A TLS failure is never resent.

### Handling errors

Everything the client throws is either a `MetabaseError` or a Node error it deliberately leaves alone.
`toMetabaseError` normalizes an unknown throw into the taxonomy; `isHttpNotFound` answers whether one
came off the wire as a 404; `isFileNotFoundError` answers the unrelated question of a file that is not
on disk.

```ts
import { readFile } from "node:fs/promises";

import {
  CardCreateInput,
  createClient,
  isFileNotFoundError,
  isHttpNotFound,
  parseJson,
  toMetabaseError,
} from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

try {
  const source = await readFile("./card.json", "utf8");
  await mb.card.create(parseJson(source, CardCreateInput, { source: "card.json" }));
} catch (error) {
  if (isFileNotFoundError(error)) {
    console.error("no such file: ./card.json");
  } else if (isHttpNotFound(error)) {
    console.error("the collection this card names is gone");
  } else {
    const failure = toMetabaseError(error);
    console.error(failure.category, failure.userMessage, failure.isRetryable);
  }
}
```

The two checks answer different questions and neither substitutes for the other: `isFileNotFoundError`
tests for a Node `ENOENT`, while an HTTP 404 arrives as an `HttpError` carrying `status: 404`. That
`HttpError` also carries a `kind` separating a route this Metabase does not serve from a row that is
gone, and `fieldErrors` for a 400 the server attributed to named request fields.

A 400 refusing a remote-sync move carries the content behind it: `nonRemoteSyncedDependencies` lists the ids of the content outside remote sync that must enter it first, and `remoteSyncedDependents` lists the synced content, as model name to id, that uses what the request tried to archive or move out of sync. Both are `null` on any other failure, and the error's message names the same content.

### Cancellation

The client registers no signal handler and reads no process state, so cancellation reaches it as an
`AbortSignal` the host owns. Three places take one and they compose: `ClientOptions.signal` cancels
every request a client makes, `RequestOptions.signal` cancels a single request, and
`PollOptions.signal` stops a wait loop. `OAuthLoginInput.signal` cancels a login, which runs before there is a client (see Auth). Each is folded together with the request timeout, so whichever
fires first ends the work. A method's first call may also wait on the client's one shared server probe; the method's `signal` ends that caller's wait, while the probe itself belongs to the client and is cancelled only by `ClientOptions.signal`, so a later call still finds it settled. The probe has a limit of 10 seconds of its own, which the method's `timeoutMs` does not change, and `ClientOptions.trustedServer` avoids it where a method checks the server before it sends its request.

```ts
import { createClient, isTransformRunTerminal, pollUntil } from "@metabase/client";

const shutdown = new AbortController();
process.on("SIGINT", () => shutdown.abort());

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0", signal: shutdown.signal },
);

const cards = await mb.card.list({ f: "mine" }, { signal: AbortSignal.timeout(5_000) });

const finished = await pollUntil(
  async (signal) => mb.transform.getRun(42, { signal }),
  (run) => isTransformRunTerminal(run.status),
  { intervalMs: 1_000, backoff: "exponential", signal: shutdown.signal },
);

console.log(cards.data.length, finished.status);
```

A poll that ends because the caller's signal aborted rethrows that signal's own reason, so a
cancellation is never reported back as a polling `TimeoutError`.

`PollOptions.onPoll` is shown every poll of a wait, the last one included, as a `PollProgress`: the polled `value` and the `elapsedMs` since the wait started. A host draws its own progress from it, since the client writes to no stream. What it throws ends the wait with that error. The methods that wait type it by what they poll: `gitSync.import`, `gitSync.export`, `gitSync.stash` and `gitSync.waitForTask` show it the current `SyncTask` or `null`, `transform.run` the `TransformRun`, and `database.syncSchema` the `Database`.

### Servers of different versions

The client supports a window of Metabase majors, `KNOWN_RANGE`, and resolves a `ServerProfile` for the server it talks to — from `/api/session/properties` on the first call that needs it, or from a profile the host cached earlier and passes as `ClientOptions.server`. Every resource method declares the features it needs. The server decides whether a request is allowed; when it refuses one for lacking a feature, the client reads a profile it probed itself and throws a `CapabilityError` naming the feature, so a profile cached before an upgrade or a license change never refuses what the server would serve. One refusal stays an `HttpError`: `metadataSync.apply` on Metabase 66, which answers 422 with the `errorCode` `metadata-sync-format-version-differs`.

```ts
import { CapabilityError, createClient } from "@metabase/client";

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const server = await mb.server();
console.log(server.version?.tag, server.edition, server.skew, server.features.transforms);

try {
  await mb.transformJob.setActive(true);
} catch (error) {
  if (error instanceof CapabilityError) {
    console.log(error.developerDetail.reason, error.developerDetail.feature, error.message);
  }
}
```

A parameter an older server rejects is sent, and the rejection is explained the same way: `mb.revision.list("measure", 1)` on a server without measures, `mb.dependency.graph("measure", 1)` below 59, an input naming a saved test fixture in `mb.dataTest.create` / `mb.dataTest.update` for `dataTestFixtures` below 66, or a tier-named `data_layer` (`final`, `internal`, `hidden`, `TableDataLayerTier`) on a server that still speaks medallions (`gold`, `silver`, `bronze`, `copper`, `TableDataLayerMedallion`) throws the `CapabilityError` naming the feature. A parameter a server without it would drop or rewrite without a word is refused before any request leaves, judged against a profile the client probed itself rather than one handed in: `mb.table.list({ "can-query": true })` or `"can-write"` asks for the access filters below 59 (a filter set to `false` asks for nothing), `"include-transform-targets"` for `tableListTransformTargets` below 60, `"published-only"` for `tableListPublishedFilter` below 63, `{ "unused-only": true }` for the `dependencies` token, a `"data-layer"` name the server does not speak, which the client filters by itself through 65 (a tier name on 58 for `tableDataLayerTiers`, a medallion name from 59 as `superseded-by-feature`), `mb.table.update` with `visibility_type` and `mb.table.list` with `visibility-type` for `tableVisibilityType` from 66, which drops both unread (the refusal names `data_layer`), `mb.database.list({ saved: true })` for `savedQuestionsDatabase` from 66, which has no Saved Questions virtual database, `mb.field.update(id, { data_sensitivity })` and `mb.field.setDataSensitivity` for the sensitivity column below 64, `mb.field.update(id, { nfc_path })` for `fieldNfcPathWrite` from 64, where only sync sets it, `mb.dataTest.create` / `mb.dataTest.update` of a transform test with a non-null `now` for `dataTestFixedClock` below 66, which drops it unread, `mb.dataTest.runAdhoc` with `health: true` for the `data-test-quality` token, which a 67 build that predates the token does not check, `mb.dataAction.update` with `collection_id` for `dataActionCollections` or `table_id` for `dataActionsWithoutModel` below 65, which strips the key, `csv_include_bom: true` on `mb.card.exportQuery` or `mb.dataset.exportQuery` for `exportCsvByteOrderMark` below 63, `merge: true` on `mb.gitSync.import` or `mb.gitSync.export` for `remoteSyncMerge`, without which a server runs a plain sync, `mb.gitSync.updateSettings` with `remote-sync-transforms` for `remoteSyncTransformsSetting` on 58 and from 66, which drop it unread, a query whose field filter or temporal-unit tag names its column only by `field-id` on `mb.card.create` / `mb.card.update`, `mb.dataAction.create` / `mb.dataAction.update`, `mb.dataset.queryMetadata`, `mb.document.create` / `mb.document.update` (over the inline `cards`) and `mb.transform.create` / `mb.transform.update` (over a query `source`) for `templateTagFieldId` below 66, which drops the key and keeps the filter bound to no column (`mb.dataset.query`, `mb.dataset.native` and `mb.dataset.exportQuery` send it, and an older server fails it with its own error), `mb.search.query({ verified: true })` for the `content_verification` token (a server granting `official_collections` alone takes the filter without applying it, and one granting neither answers 402, which is explained as above), and `mb.pulse.create` / `mb.pulse.update` with non-empty `parameters` for the `dashboard_subscription_filters` token, each with the `CapabilityError` naming the feature; without the parameter neither method consults the profile. A method whose whole answer a server without the feature would misread is refused the same way: `mb.gitSync.syncedCollections()` before any request (such a server lists its collections without `is_remote_synced`, which would read as an empty sync scope), and `mb.gitSync.branch()` / `mb.gitSync.trackedBranch()` / `mb.gitSync.remote()` by the profile their one read of the session properties settles, which reads the settings afresh (an EE server without the `remote_sync` token still shows them), throw the `CapabilityError` for `remoteSync`. `mb.metadataSync.request()` throws the one for `metadataSync` before any request, since Metabase 66 answers it in a format the client does not read. `mb.dataTest.listWithLastRun(type)` throws the one for `dataTestRuns` before any request: 65.0 lists no newest run, and 65.1 and later list it in an older shape (`transform_test_id`, no `test_type`). `mb.table.update` refuses a medallion name before the request on a server that names tiers, because that server would map it onto a tier rather than reject it, with a `CapabilityError` whose `RequirementFailure` has reason `superseded-by-feature`: the server has `tableDataLayerTiers`, which takes the value out of its vocabulary; and throws a `PartialWriteError` after the request when the table the server answers is not in the `collection_id` asked for, because some patch releases of every major before 62 drop the key without a word: the rest of the update was applied and repeating it still leaves the table where it was, so it is not retryable, and its `developerDetail.answered` says whether the server reported the collection the table stayed in or left the key out of its answer.

These refusals before the request are the client's own judgement from its feature rules, which place a server by its major and its token, so a feature backported to an older release, or a rule that is wrong, is refused although the server would serve it. A host that knows better passes `ClientOptions.onPreflightSkipped(skipped)`: when it is set, each such refusal is handed to it instead of thrown as `{ kind: "refused", refusal }` (the `CapabilityError` it would have thrown), once for every feature the call lacks, and the call goes on, so the server answers it. A check whose probe fails short of an interrupt is handed over as `{ kind: "unverified", failure }` and the call goes on unchecked; an interrupt still ends it. The exceptions are `mb.gitSync.branch()`, `mb.gitSync.trackedBranch()`, and `mb.gitSync.remote()`, whose read of the session properties is the answer itself, so a failed read fails them. The argument is a `SkippedPreflight`. A server that truly lacks the feature may then ignore or rewrite what it does not support and answer without saying so, which is why the hook exists rather than a switch: the host can tell its user what was let through. It is called synchronously and not awaited, and a hook that throws fails the call with that error. It never sees input the client rejects, a refusal read from the server's own state (pivoted exports turned off, an unset or unreadable tracked branch), the `PartialWriteError` judged from an answer, or a refusal the server answered, which is explained as above whether or not the hook is set. A `CapabilityError` the client refused with before the request carries no `cause`; one explaining a server's refusal carries that `HttpError` as its `cause`.

A method's return type is the shape the newest supported server answers. Where an older server answers differently, the method parses that server's exact wire shape and converts it forward, so `mb.transform.get(5)` carries `target_table_id` on every server (a hydrated `table` on the oldest generations, the column on the rest), `mb.transformJob.run(2)` answers `{ message, started, run_id }` whether the server reports an opaque stub or a numeric run id, and each of `mb.library.get()`'s `effective_children` is `{ id, name, description, type, is_remote_synced }`. A field the server cannot report is `null`; the profile's `features` say why. A response that fails its generation's schema is a `ResponseShapeError` naming the server version and the fields that were off — never a silent fallback to another shape.

A release newer than the window is placed one past the newest known major with `skew` `"newer-than-known"`. A development build (any tag that names no release: `vUNKNOWN`, `vLOCAL_DEV`, `-SNAPSHOT`) is `"development"`, ahead of every release, so it holds every version-gated rule that is still current, including one written for an unreleased major. In both cases additions pass through the loose schemas, and a method is refused only for a token feature or for a rule that ended at an earlier major (`reason` `"version-too-new"`). A server older than the window is `"older-than-known"`, evaluated at its own major, so each method it lacks refuses by name. The client never takes a version from the caller: a profile comes from a probe, so two consumers of one server cannot disagree about what it is.

### Remote-sync worktrees

On Metabase 66 every request runs in a remote-sync worktree: the main app, or a copy of the synced content an admin works on against its own branch. `ClientOptions.worktree` (a `WorktreeChoice`: `"main"` or a worktree's positive integer id) names the one every request of the client works in, sent as `X-Metabase-Worktree-Id`; left out or `null`, none is named and the server decides, putting an admin in the worktree they checked out and everyone else in the main app. `mb.with({ worktree })` derives a client working elsewhere on the same transport.

```ts
const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0", worktree: 3 },
);

await mb.gitSync.import({ wait: { intervalMs: 2000, timeoutMs: 600_000 } });
const main = mb.with({ worktree: "main" });
```

A server without `remoteSyncWorktrees` (before 66, or without the `remote_sync` token) ignores the header and answers from the main app, so a client naming a worktree id refuses every request there before it is sent, with the `CapabilityError` for `remoteSyncWorktrees`, through `onPreflightSkipped` like any other such refusal; `"main"` is sent to every server. A non-admin naming any worktree, or an id the server lacks, gets the server's own 403 or 400. The session properties carry the main app's `git-sync-branch` in every worktree (`remote-sync-branch` on a server without `gitSyncSettingNames`, though a 66 patch release may carry either name), so git-sync reads the branch of the worktree the client works in from that worktree (`GET /api/ee/remote-sync/worktree/:id`) or, naming none, from the worktree the caller checked out (`GET /api/user/current`), and from the setting where either is the main app's own row (`is_default`), whose `branch` is empty whatever the setting says: `mb.gitSync.branch()`, `trackedBranch()` and `remote()` report it, and import, export and the export preflight assert it. `mb.worktree` lists, gets, creates and deletes worktrees and checks one out for the calling admin (`checkout({ worktree_id })`, `null` for the main app).

### Endpoints the client does not model

`createClient` forwards `requestParsed`, `requestRaw` and `requestStream` off the transport it builds,
so an endpoint with no resource method behind it costs a schema and a path rather than a second HTTP
client. `requestParsed(schema, path, opts)` takes the schema first, and the path is joined to the
instance URL by concatenation, so a Metabase served under a subpath needs nothing extra.

```ts
import { z } from "zod";

import { createClient } from "@metabase/client";

const Login = z
  .object({ timestamp: z.string(), device_description: z.string(), ip_address: z.string() })
  .loose();

const mb = createClient(
  { url: "https://metabase.example.com", credential: { kind: "apiKey", apiKey: "mb_..." } },
  { userAgent: "my-app/1.0.0" },
);

const logins = await mb.requestParsed(z.array(Login), "/api/login-history/current");
for (const login of logins) {
  console.log(login.timestamp, login.device_description, login.ip_address);
}
```

`requestRaw` answers the `Response` for a caller that wants a header or a status code, and
`requestStream` a `ReadableStream` for a download. All three take the same `TransportRequestOptions`,
so `method`, `query`, `body` and `expectContentType` are set the way a resource method sets them.
A stream's `timeoutMs` bounds the wait for the headers and then each wait for the next chunk, never the whole download: a body that sends nothing for that long fails with a `TimeoutError`, and one that breaks off with a `NetworkError`.

`@metabase/client` re-exports the curated surface below, and the samples above import from it. The
package manifest's `exports` map names what is also reachable directly at `@metabase/client/<path>` —
`@metabase/client/http/transport`, every file under `domain/` and `resources/` — for what the
barrel does not carry, which is how `paginatePages` is reached at `@metabase/client/paginate`. A
module the map does not name is package-internal and free to move.

## Public surface

### Client and transport

`createClient(credentials, options)` is the entry point: it builds a transport and returns a
`MetabaseClient` forwarding the three request methods, so an endpoint the client does not model still
costs a consumer nothing. `MetabaseClient` is `ReturnType<typeof createClient>` rather than a written
interface, so it tracks the factory instead of freezing it.

`createTransport(credentials, options)` returns the `Transport` underneath, with the same three
methods: `requestParsed(schema, path, opts)` (the only typed-JSON path), `requestRaw`, and
`requestStream`, and a fourth, `requestJsonText(schema, path, opts)`, which answers the body as the text it
arrived in once the schema accepts it. The caller supplies its own `userAgent`; the client never invents a wire identity.
Retries are idempotency-aware — GET/HEAD/OPTIONS retry on network failures, timeouts and retryable status codes, other methods are sent once, and `RequestOptions.idempotent` overrides either default. A TLS failure is never retried.
`requestParsed`, `requestJsonText` and `requestText`, which answers a response's status, headers, URL and body text, read the body within the request's timeout and retries, so a body that drops or stalls after the headers is a `NetworkError` or a `TimeoutError`, and a GET reading it is sent again.

`TransportRequestOptions` is the whole wire request these methods accept. `RequestOptions` is the
`{ signal, timeoutMs, retries, idempotent, secrets }` subset a caller hands to a higher-level method, leaving
`method`, `query`, `body`, `expectContentType` and `readOnly` to that method. `readOnly` marks a request that changes nothing on the server whatever its method, such as a query Metabase serves over POST: a request guard sees it as `GuardedRequest.readOnly`, and it is still sent once. `ClientOptions.getServerTag` (a
`ServerTagResolver`) lets the host name the Metabase version a `ResponseShapeError` reports; the error's `serverSkew` is the profile's `skew`, and a `newer-than-known` server is named as newer than the client supports in the message's lead line.

Where the answer to a request is read into an error, each non-empty string its JSON body sends
under a key that looks secret is masked as `[REDACTED]` beside the credential, for that request
only. A key looks secret by its last word, split at `-` and `_`, case aside: `password`, `pass`,
`passphrase`, `secret` or `token`, or `key` or `keystore` after another word, as in
`tunnel-private-key`. A last word `value` or `override` is set aside, as in
`ssl-key-password-value` and `email-smtp-password-override`, and `conn-uri` and
`service-account-json` look secret whole. A value of another kind under such a key
is passed over, and a form, URL-encoded parameters, a stream, bytes and plain text are not read.
`RequestOptions.secrets` lists values a request sends that no key reveals, masked the same way;
`setting.set`, whose key travels in the path, names a string value there when the key looks secret.
In an answer that is JSON, all of these and the credential are masked inside its string values
alone, so a field the server names keeps its name. The longest is masked first, so a secret that
holds another, as a connection URI holds its password, is masked whole.

Types: `MetabaseClient`, `Transport`, `ClientCredentials`, `ClientOptions`, `RequestOptions`,
`TransportRequestOptions`, `ServerTagResolver`, `HttpMethod`, `ExpectedContentType`, `QueryValue`, `WorktreeChoice`,
`ListResult` (the `{ data, total }` a non-paginated list method returns).

### Errors

`MetabaseError` is the abstract root of the taxonomy: `NetworkError`, `TimeoutError`,
`ValidationError`, `ResponseShapeError`, `ConfigError`, `PermissionError`, `InternalError`, `FailedResultError`,
`AbortError`, `ChainedRequestError`, `UnknownError`, `PartialWriteError`, `CapabilityError`, and `HttpError`. Every one carries a `category`
(`ErrorCategory`), an `isRetryable`, a `userMessage`, and a `developerDetail` typed per class —
`NetworkErrorDetail`, `TimeoutErrorDetail` (the `HttpTimeoutDetail | PollingTimeoutDetail` union),
`ValidationErrorDetail`, `ResponseShapeErrorDetail` (the
`ZodResponseShapeDetail | DecodedResponseShapeDetail | UnparseableResponseShapeDetail` union), `UnknownErrorDetail`,
`HttpErrorDetail`, `PartialWriteDetail`, `RequirementFailure`, and `null` where the class has nothing to add.

`ResponseShapeError` covers every 2xx whose payload the client cannot read: a schema parse failure
carries the request context and the Zod issues, and a hand-decoded body or header — a bare scalar, a
`metabase-…` response header — carries the source it was read from and the raw value. A body that is not JSON at all carries the request context and the body's length, never its text.

`ConfigError` and `InternalError` split blame: the first is input a caller could correct, the second
is a caller that violated a function's contract, which is a bug in the calling code.
`PermissionError` is a `ConfigError` for a call refused before it is sent because the caller may
not read what it needs, such as git-sync's tracked branch, which only admins see.
`FailedResultError` is neither: the operation ran and its result is a failure — a test that did not
pass, a run that ended errored — with nothing to debug beyond the result itself. `HttpError`
carries the status and response body, redacted of known secrets at construction, plus a `kind`
(`HttpErrorKind`) separating a route Metabase does not serve from a row that is gone, and a credential Metabase did not accept (`auth`, 401) from a request it refused for an identified user (`forbidden`, 403) or that conflicts with existing state (`conflict`, 409);
`isHttpNotFound(value)` answers the coarser question of whether a thrown value is an `HttpError` with
status 404. `ChainedRequestError` wraps a cause and delegates its category and retryability to it.
`toMetabaseError(unknown)` normalizes a thrown value into the taxonomy.

A request URL an error carries, in its message or its `developerDetail`, is shown as `redactUrl`
shows it (see Utilities), and so is the URL where a `NetworkError`'s runtime message quotes it.
So is the URL a redirect's `Location` header names, in an `HttpError`'s
`developerDetail.responseHeaders`. An OAuth token exchange, refresh or revocation that fails masks
the code, the code verifier or the token it sent.

A `NetworkError` carries a `kind` (`NetworkErrorKind`): `tls` for a connection the client refused to trust or could not negotiate, such as an untrusted or expired certificate, and `unreachable` for every other transport failure. A `tls` failure is not retryable (`isRetryable` is `false`), since a certificate the client will not trust fails the same way on every attempt. The constructor takes it as its second argument: `new NetworkError(message, kind, developerDetail)`. A response body that fails after the headers fails as the request would have before them: a `TimeoutError` when the request's own timeout cut it off, a `NetworkError` when the connection dropped, and the signal's reason when the caller cancelled it. For a `fetch` the caller makes itself, `networkErrorKind(error)` from `@metabase/client/http/errors` answers the kind the client would give the failure.

An `HttpError`'s `serverMessage` is what the server itself said about the failure — its envelope's message or field errors, or a plain-text body — and `null` when it said nothing and the message is the client's own.

`PartialWriteError` (category `partial-write`, not retryable) is a write the server answered as a success having applied all but one field: neither a failure nor a success, and repeating it rewrites what landed while leaving that field as it was. Its `PartialWriteDetail` names the `method`, `path` and `field`, the value `requested`, and in `answered` a `PartialWriteAnswer`: `PartialWriteReported` (`{ kind: "reported", value: number | null }`, the value the server's answer reported, `null` when it reported the field empty).

An `HttpError` also carries `errorCode`, the envelope's `error-code` when the throw site published a machine-readable name for the answer, else `null`. `dataTest`'s `create`, `update` and `run` refuse that way when the server declines to run the test at all, under a code prefixed by the test's type (`transform-test.`, `card-test.`, `segment-test.`, `measure-test.`, `action-test.`), and `isDataTestCode(code)` accepts any such code, including one newer than this client. A refusal that names tables (`missing-inputs`, `unused-inputs`, `duplicate-input-table`, `missing-input-columns`) carries them on `HttpError.tables`; one that names columns carries them on `HttpError.tableColumns`, keyed by table (`missing-input-columns`), or `HttpError.columns` (`duplicate-output-columns`); and `unknown-placeholder` carries the placeholders on `HttpError.placeholders`. `create` and `update` answer the authoring refusals at 400 (`missing-inputs`, `unused-inputs`, `duplicate-input-table`, `unparseable-source`, `unremapped-reference`, `no-expectations`, `unknown-placeholder`, `missing-input-columns`) and the environment ones at 422 (`unsupported-transform`, `unsupported-driver`, `uncompilable-subject`, `archived-subject`); `run` adds `setup-failed`, `query-failed` (Metabase 65 names it `transform-failed`) and `duplicate-output-columns`, also 422. A `now` on SQL written by hand is refused at 501 (`now-on-native-sql`). The remaining names (`unknown-column`, `ambiguous-column`, `colliding-columns`, `unsupported-format`, `expectation-failed`) never refuse a run: they arrive as one expectation's own `error`, whose `type` is the server's internal name for the same code. A failing expectation is a result, not a refusal: `run` answers a `DataTestRunResult` whose `status` is `failed` and whose expectations report what they found.

Three helpers read raw thrown values away from the HTTP boundary. `isFileNotFoundError(value)` reports a
Node `ENOENT` filesystem error — a missing file on disk, never an HTTP 404, which arrives as an
`HttpError` with `status: 404`. It answers `boolean` rather than narrowing to `NodeJS.ErrnoException`,
which would put `@types/node` on every consumer's dependency list. `hasErrorCode(value, code)` is the same check for any Node system error `code`, such as `EEXIST` or `EACCES`. `errorMessage(value)` reads a
message off an unknown throw.

`isNonInterruptFailure(value)`, at `@metabase/client/errors`, narrows a thrown value to a `MetabaseError` that is not an `AbortError`: what a caller treating a request as optional sets aside, while an interrupt still ends the work and a throw outside the taxonomy still surfaces.

### Auth

`oauthLogin(input, deps)` runs the loopback-redirect authorization-code flow with PKCE and returns
an `OAuthCredential`. `refreshOAuthCredential` exchanges the rotating refresh token;
`revokeOAuthCredential` revokes both tokens server-side and reports whether the server advertised a
revocation endpoint. Types: `Credential` (the `ApiKeyCredential | OAuthCredential` union),
`TransportCredential` (`Credential | SessionCredential | AnonymousCredential`, what `ClientCredentials.credential` takes), `CredentialRefresher`, `OAuthLoginInput`, `OAuthLoginDeps`.

`OAuthLoginInput.signal` cancels a login at any point: before it starts, during discovery, client registration or the token exchange, or while it waits for the browser's redirect. The request in flight is cancelled, the loopback callback port is freed at once, and the login rejects with the signal's reason when that is a `MetabaseError`, else with an `AbortError` carrying its message.

Unless the caller passes `metadata` from `tryDiscoverMetadata`, which makes the same check, `oauthLogin` checks that the server grants the full-access scope the REST API needs: a discovery document that lists it in `scopes_supported` settles it (Metabase v62 from the patch that introduced the scope, and v63), and otherwise the server's version does (`oauthFullAccessScopeUnadvertised`), because v64 and newer grant the scope without advertising it; a server that cannot is refused with a `ConfigError`. `tryDiscoverMetadata` takes a signal as well. A discovery endpoint answering 5xx, 429 or 408 is an `HttpError`, and one whose body drops is a `NetworkError` or `TimeoutError`, never a server without OAuth: an outage says nothing about what the server supports.

### Versions and requirements

`probeServer(client)` reads `/api/session/properties` and returns a `ServerInfo`: the version, the edition the tag stamps, the build date and hash, and the token-feature map, each but the version `null` when the server does not report it. `parseTag(tag)` reads a tag into a `ServerVersion`, a `ReleaseVersion` (`{ kind: "release", tag, major, patch }`) or a `DevelopmentBuild` (`{ kind: "development", tag }`); `describeVersion(version)` words it for a message (the tag, or `development build <tag>`); `StoredServerVersion` reads a persisted version back by re-deriving it from its tag; `editionFromTag(tag)` reads the `Edition` (`"oss"` | `"ee"`) Metabase stamps into the tag's leading number (`v0.` / `v1.`, a hotfix's fourth number and a `-SNAPSHOT` suffix included), `null` when the tag carries none.

`createServerProfile(info)` turns a `ServerInfo` into the `ServerProfile` the client reasons with: the raw facts (`version`, `buildDate`, `hash`, `edition`, `tokenFeatures`), the derived `features`, and `skew` (`Skew`) — `"supported"` inside `KNOWN_RANGE` (`{ min, max }`, the majors the client is built against), `"older-than-known"` below it (the server keeps its real major and each refusal is explained feature by feature), `"newer-than-known"` above it, `"development"` for a development build. A newer release is evaluated as `KNOWN_RANGE.max + 1`, a development build as `"development"` (`RuleMajor`), which passes every `since` and fails every `until`; the edition of a server whose tag carries none is `"ee"` when any premium feature is granted and `"oss"` otherwise. `client.server()` returns the profile a read chooses its shape by: the profile in force, which is the newest probe answer this client applied, else the one passed as `ClientOptions.server`, else one probed now; the newest probe started is awaited while it is in flight, and its failure falls back to the profile in force by then; `client.verifiedServer()` returns a profile the client probed itself, never the one passed in: every caller shares the newest probe started, in flight or settled, and when it fails the newest answer the client applied stands in for it. That answer is memoized until the client reads the session properties again (`mb.session.properties()` does, a git-sync branch read does, and so does a pivoted export's check of the `enable-pivoted-exports` setting), so a long-lived consumer whose server is upgraded or licensed mid-session builds a new client to see it. Probes are ordered by when they started, and an answer is applied unless a probe started after it has been applied already. `ClientOptions.onServerProbed(info, profile)` is called with the `ServerInfo` of every probe answer the client applies and the `ServerProfile` derived from it, so a consumer that passes a cached profile can keep its cache current: it never sees an older answer after a newer one, and an answer outliving a later probe that failed still reaches it; it runs before the calls waiting on the probe resume and is not awaited, so a consumer with slow work (a cache write) keeps that promise and settles it itself; and a hook that throws fails the probe, which is then not applied. `client.probesSettled()` resolves once no probe the client started is in flight, whatever each answered, and starts none, so a consumer about to exit can wait for every call of the hook first; each probe is bounded by its own timeout and the client's signal. A shape error names the profile in force when its request started — the newest probe answer applied, or else the one passed in — which is the profile its reader was chosen for; `getServerTag` names the server in an HTTP error and in a shape error read with no profile in force, and defaults to the tag of the profile in force. There is no option to assume a version.

`Features` is a record of named booleans over `FEATURE_RULES`, the one table that relates a behaviour to the majors and token feature it needs (`FeatureRule`: `{ since, until?, tokenFeature? }`); `evaluateFeatures(major, tokenFeatures)` evaluates it for a `RuleMajor` (a release major, or `"development"` for a build ahead of every release), `FEATURE_NAMES` lists the keys, and `isFeatureName` narrows a string to one. Names describe behaviour (`transformTargetTableId`, `libraryChildrenCarryType`), never a version. Consumers branch on a feature, never on a major — `features.ts` is the only module that compares one.

`METHOD_REQUIREMENTS` names, per client method (`"transform.get"`, `"gitSync.branches"` — the `MethodKey` as the method is reached on the client), the features it needs, strictest first; `methodRequirements(key)` reads one entry, `METHOD_KEYS` lists the keys, and `isMethodKey` narrows a string to one. When a gated method's request fails the way a server rejects what it lacks (a 402 premium refusal, an unrouted 404, or a 400 on a value outside an older enum or a body an older route reads in another shape), the client probes the server and throws a `CapabilityError` when that profile lacks a feature the method needs — a version gate reads `This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it.`, a token gate `This operation requires the 'remote_sync' premium feature (not enabled on this server).` — and the error's `developerDetail` is a `RequirementFailure` carrying `reason`, `detail`, `feature`, `since`, `tokenFeature` and `serverVersion` — a Zod schema as well as a type (with `RequirementReason` for its `reason` enum), so a consumer that reports the refusal in its own output can describe it. A server that turns out to have every feature failed for another reason, and its own error stands, unless it is inside `KNOWN_RANGE` and answered with Metabase's own unrouted 404 (`isUnroutedAnswer`), as a build cut before its major's release does for a route its version should serve: that throws a `CapabilityError` whose `reason` is `route-missing`, naming the feature the route carries (`This operation needs 'actionTests', which this server (v1.66.0.4-beta) should serve by its version, but it has no route for the request. A pre-release build can lack what its release serves; if this is one, a later build may serve it.`). A 400 is also an ordinary validation failure, so it stands as the server's own `HttpError` when its field errors (`fieldErrors`, `specificFieldErrors`) name a field the missing parameter feature does not gate: a `mb.table.update` carrying a tier-named `data_layer` to a server that speaks medallions, alongside another field that server rejects, throws that field's rejection rather than the tier floor. A 400 that names no field, or one from a server lacking a feature the method itself needs, is the refusal. A method that needs nothing never consults the server; a newer release or a development build is placed past the newest known major, so only a token can explain a refusal there. `checkFeatures(features, profile)` is the check itself, over any feature list (`methodRequirements(key)` gives a method's), answering the first feature the profile lacks, and `featureFailures(features, profile)` answers every one, `featureGap(profile, feature)` says which half of a rule the profile fails (`FeatureGap`: `{ kind: "version" }` for a server older than the rule, `{ kind: "ended", until }` for one newer than its last major, or `{ kind: "token", tokenFeature }`), and `ruleGap` is the same question asked of a bare rule. `featureAvailability(feature)` says which servers hold a feature, from its rule: `v64+`, or `token dashboard_subscription_filters` when every supported server meets the version floor. `featureImplies(feature, other)` says whether every supported server that holds `feature` also holds `other`: the majors its rule spans lie within the other's, and it needs the other's token feature, if the other needs one, so `featureImplies("transformTests", "transforms")` is `true`. A consumer that describes what a server can do — gating a test lane, or filtering prose by the server it targets — reads the same check.

Some input fields take a value only some servers accept. `@metabase/client/version/input-gates` records each such field on the input schema that holds it, in a registry of the client's own rather than Zod's global one. `inputGatesOf(schema)` answers the `InputGate` entries recorded on a property node, or `null` when every server takes all its values. A gate names a `feature`, an `effect` (`"needs"`: the server must hold the feature; `"supersededBy"`: a server holding it reads the value as something else; `"droppedBy"`: a server holding it drops the value unread), and the `when` that triggers it (`GateTrigger`: the field `present`, one of `values`, a `nonEmpty` array, or a `nonNull` value). `gateTriggered(gate, value)` says whether a value passed for the field triggers the gate. A `droppedBy` gate is a note and nothing enforces it: `TABLE_FROM_DEFINITION_GATE` on `table_id` of `MeasureCreateInput` and `SegmentCreateInput`, which a server holding `tableFromDefinition` drops, and every server is sent because one without the feature requires it. Two `needs` gates are notes too, sent to every server: `PUBLISH_TARGET_COLLECTION_GATE` on `LibraryPublishTablesInput.collection_id`, which a server without `tablePublishTargetCollection` drops while one with it requires it, and `TRANSFORM_JOB_ACTIVE_GATE` on `TransformJobUpdateInput.active`, which a server without `transformJobActivation` drops and then reads the job back as active, so its answer shows the change did not take. The domain modules export every other gate as a const the resource enforces it by: `DATA_SENSITIVITY_GATE` on `FieldUpdateInput.data_sensitivity`, `NFC_PATH_GATE` on `FieldUpdateInput.nfc_path`, `FIELD_VALUE_WITHDRAWAL_GATE` on `display_name`, `visibility_type` and `has_field_values` of `FieldUpdateInput`, `DATA_LAYER_TIER_GATE` and `DATA_LAYER_MEDALLION_GATE` on `TableUpdateInput.data_layer`, `VISIBILITY_TYPE_GATE` on `TableUpdateInput.visibility_type`, `DATA_LAYER_WITHDRAWAL_GATE` on `data_layer` of `TableUpdateInput` and `TableBulkEditInput`, `DATA_ACTION_COLLECTION_GATE` on `DataActionUpdateInput.collection_id`, `DATA_ACTION_TABLE_GATE` on `DataActionUpdateInput.table_id`, `SUBSCRIPTION_FILTERS_GATE` on `parameters` of `PulseCreateInput` and `PulseUpdateInput`, and `REVISION_ENTITY_GATES` (`measure`, `transform`, `action-test`, `card-test`, `measure-test`, `segment-test`, `transform-test`) on `RevisionRevertInput.entity`. A server lacking the feature is refused or explained the way its method's own requirement is. A field filter or temporal-unit tag that names its column only by `field-id` sits inside a query the inputs leave open, so it carries no gate: `templateTagFeatures(query)` on `@metabase/client/domain/query` answers the features such a query needs, `templateTagFieldId` for that tag.

A resource whose wire shape differs between generations exports from its `@metabase/client/domain/<r>` module, beside the canonical schema, a reader that picks the exact schema for a `Features` and converts forward: `transformDetailSchema(features)` and `transformRowSchema(features)` read a `Transform` (the older generations' hydrated `table` on the detail endpoint, and no link on the rest, become `target_table_id`, and a Python source's `source-tables` keyed by alias becomes the list of `TransformSourceTableEntry`, whose `database_id`, `schema` and `table` are `null` for a table named by id alone; `transform.create`, `transform.update` and `transformPython.testRun` send the list back keyed by alias to such a server, `transformSourceBody(source, features)` and `pythonTestRunBody(params, features)` being the writers), `fieldRemappedValueSchema(features, sameField)` reads a `FieldRemappedValue` from the first cells of a row a generation pads with display columns, `transformJobSchema(features)` reads a `TransformJob` whose `active` is `null` on a generation that cannot switch jobs off, `transformJobRunResultSchema(features)` reads a `TransformJobRunResult` (`{ message, started, run_id }` — a stub id is `started: null, run_id: null`, the request accepted and the outcome unsaid; a numeric or null id is `started: id !== null, run_id: id`), and `libraryWireSchema(features)` with `toLibrary(wire, listing)` reads a `Library` whose `LibraryChild` entries carry `type` from the wire where the generation sends it and `is_remote_synced` from the collection listing on every generation (`LibraryCollectionInfo`, `LibraryListing`). A `Table` reads as Metabase 66 answers it wherever it appears: `tableSchema(table, features)` reads any schema of a table, and `databaseSchema(features)`, `queryMetadataSchema(features)` and `tableForeignKeySchema(features)` read the `Database`, `QueryMetadata` and `TableForeignKey` that carry tables; `field.get` reads the `table` it hydrates the same way. It drops the `is_published`, `collection_id` and `transform_id` a server before 66 sends, which 66 keeps on no table, and leaves the `collection` and `transform` a server sends in place (`withoutPublicationAndTransformKeys`). Its `data_layer` alone says whether it is hidden: a server before 66 says so in `visibility_type`, which the table drops, and its layer is read as 66's upgrade writes it, so any `visibility_type` is the hidden layer (`hidden`, or `copper` on 58), and on a tier server a visible table in no layer or in `hidden` is `internal`. `erdSchema(features)` reads an `Erd` whose `ErdNode.data_layer` is the table's layer, `hidden` for a table such a server marks hidden and `null` for a visible one, whose layer such a server does not draw. A `FieldDetail`, which `field.get` and `field.update` answer, is a `FieldWithDataSensitivity` (its `data_sensitivity` `null` for an unlabelled field) on a generation with the label and a plain `Field` without the key elsewhere, told apart by `hasDataSensitivity`. Each `null` in a canonical field means "this server cannot say". `ResponseShapeError.developerDetail.serverSkew` carries the profile's `skew`, and a `newer-than-known` server is named as such in the message's lead line.

Types: `ServerInfo`, `ServerProfile`, `ServerVersion`, `ReleaseVersion`, `DevelopmentBuild`, `Skew`, `Edition`, `FeatureName`, `FeatureRule`, `RuleMajor`, `Features`, `FeatureGap`, `VersionGap`, `EndedGap`, `TokenGap`, `MethodKey`, `RequirementFailure`, `RequirementReason`, `InputGate`, `GateEffect`, `GateTrigger`, `PresentTrigger`, `ValuesTrigger`, `NonEmptyTrigger`.

### Resource schemas

Every Metabase resource exports a full schema and a compact projection: `Card`/`CardCompact`,
`Collection`/`CollectionCompact`, `Dashboard`/`DashboardCompact`, `Database`/`DatabaseCompact`,
`Document`, `Field`, `FieldValues`, `Glossary`, `Library`, `Measure`, `ModerationReview`, `Notification`,
`ParameterValues`, `Pulse`, `SearchResult`, `Segment`, `Setting`, `Snippet`, `Table`, `Timeline`,
`TimelineEvent`, `Transform`, `TransformRun`, `TransformRunSummary`, `TransformMemberRun`, `TransformIndex`, `TransformIndexRequest`, `TransformJob`,
`TransformTag`, a data test's `DATA_TEST_SCHEMAS` (one per type) with `DataTestCompact`, `DataTestRun`, a test suite's `TestSuite` and `TestSuiteRunRecord`, a test fixture's `TestFixture` with `DataTestColumnWrite`, the closed column a body writes,
`ReplacementRun`, `Revision`, `TableForeignKey`, `MetricDimension`,
`CurrentUser`, `User`, `PermissionGroup`, `SavedPermissionGroup` (a created or renamed group, without the listing's `member_count`), `TaskRun`, `Workspace`, `WorkspaceDatabase`, `WorkspaceInstance`, `Worktree`, `CardQueryResult` with its `ResultColumn`, `EidTranslateResult`, `SetupResult`, `Session`, `Health`, `SyncTask`, `SyncDirtyItem`,
`DashboardTab`, the dependency graph's `DependencyEntity`, `DependencyNode`, `BreakingSource` and
`DependencyGraph`, and the nested shapes they compose (`Dashcard`, `CollectionItem`, `PulseChannel`,
`NotificationHandler`, …).

The full schema is `.loose()`, so server-side additions do not break parsing. The compact projection
is `.pick(…).strip()` — the agent-facing contract, and the shape list commands render. Schemas carry
what drives query writing and content selection; sync flags, fingerprints, and timestamps are
deliberately absent.

A second class of schema describes a single response shape that has no compact pair:
`DashboardDetail`, a copy's `DashboardUncopiedCard`, `DatabaseSyncResult`, `CollectionTreeNode`, `FieldSummary`, `SettingValue`,
`TableQueryMetadata`, `QueryMetadata`, `CompiledQuery`, `SessionProperties` (what the shared probe reads), `SessionSettings` (what `session.settings` answers: those plus the setup state and the settings a consumer reads), `TokenFeatures`, a revision's
`RevisionRow` and `RevisionRevert`, the source replacement's `ReplacementCheck` and `ReplacementRunStarted`,
a metric's `MetricBreakoutValues` and `MetricDimensionListing`, the data permissions' `PermissionsGraph`
(a `DatabasePermissions` per group and database, each key left out at its least permissive value), the
dependency graph's `DependencyFindingError`, the entity relationship diagram's `Erd`, `ErdNode` and
`ErdField`, the transform inspector's `TransformInspection` and `TransformLens`, a DAG run's
`TransformDagRunResult` and `TransformDagTransform`, the Python runner's `PythonLibrary` and
`PythonTestRunResult`, git-sync's
`SyncExportPreflight`, a metadata copy's `MetadataSyncRequest`, `MetadataSyncAnswer`, `MetadataSyncApplied` and `MetadataSyncCounts`, a transform index's `TransformIndexDefinition` and `TransformIndexColumn`, a transform's `TransformRequestableIndexes`, `TransformIndexMethod` and `TransformIndexMethodField`, and a data test's `DataTestTable`, `DataTestColumn`, `DataTestRow`, `DataTestInput`, `DataTestExpectation`, `DataTestRunResult`, `DataTestRunRefusal` (the refusal a run's stored `result` holds when it was refused after it started), `DataTestExpectationResult` and `DataTestResultColumn`, and an ad hoc run's `DataTestAdhocRun`, `DataTestAdhocResult` and `DataTestHealth` (what its `health` reports per entity), with `isAdhocFileResult` to tell a test file's result from a picked entity id that no file has.

Request bodies (`<Resource>CreateInput`, `<Resource>UpdateInput`, and `MetricDefinition`, the expression
over metric and measure leaves that `metric.query` and `metric.breakoutValues` run) and the domain vocabulary enums
(`FieldBaseType`, `SearchModel`, `CollectionItemModel`, …) live in the same modules and are reached
at `@metabase/client/domain/<resource>`. `DashboardCreateInput` holds only the fields `POST /api/dashboard` reads and refuses any other key, so a dashboard's layout (`dashcards`, `tabs`) is a `DashboardLayoutInput`, sent through `dashboard.update` once the dashboard exists.

### Utilities

`Page<T>` is `{ items: T[], total: number | null }`, one page of a paged resource method's walk —
`total` is the server's count when the endpoint reports one. `PaginateOptions` carries `query`,
`pageSize` (default 50, Metabase's own server default), `offset`, `max`, and `signal`; a paged
method's own options type is that one minus the `query` it builds itself. Both come from
`@metabase/client/paginate`, alongside the `paginatePages(client, path, itemSchema, opts)` walk the
methods are built on.

`openDownload(url, { signal })` opens a GET of a file served outside any Metabase API, such as a
Metabase release jar, and answers its body as a `ReadableStream<Uint8Array>` to hash or write as it
arrives. Redirects are followed. A server that does not answer is a `NetworkError`, and one that
answers other than 2xx an `HttpError` with the status, worded as a download's answer rather than an
endpoint's. It reads no body into memory and adds no credential.

`pollUntil(fn, done, opts)` is the only wait loop. `parseJson(text, schema, opts)` is the only
`JSON.parse`. `normalizeUrl`, `displayUrl`, `redactUrl`, and `assertEndpointOrigin` are the URL
helpers, with `maskUserinfo` at `@metabase/client/url`; base URLs may carry a subpath, so request
paths are joined by concatenation and an instance URL is never reduced to its origin.
`redactUrl(url)` is a URL fit for an error: its userinfo masked as `maskUserinfo` masks it, and the
value of each `token`, `access_token`, `refresh_token`, `code`, `api_key` and `password` query
parameter replaced with `[REDACTED]`, the name matched as written. The fragment and everything else
are kept as written, and it never throws. `maskUserinfo(url)` masks a URL's userinfo as `***`, and
the userinfo of a URL its path or query carries; an `@` in a path or query that ends no userinfo
stays, except that a URL with a `:` after its `//`, as a port's, and an `@` after its host is masked
from the `//` to its last `@`, host included: `http://localhost:3000/a@b` reads `http://***@b`. A
resource method percent-encodes `:` and `@` in the path parameters and the query it sends.
