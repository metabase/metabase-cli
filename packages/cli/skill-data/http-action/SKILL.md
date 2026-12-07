---
name: http-action
description: Write a Metabase HTTP action, a call to an outside service that Metabase sends for a data app, as a YAML file in the synced repository's `actions/` folder - from a shipped template (`http_action_provider`, for Slack and Linear) or as a request of its own (`http_action`, with parameters, secrets, env values, a GraphQL body, result fields, failure conditions and a cache). Covers when one fits, paged reads within the per-user limits, the rules that refuse a file, the import, `allowed_actions`, and the secrets the user sets. Triggers - "add an HTTP action", "the app needs an action that doesn't exist", "call an outside API from Metabase", "post to Slack", "read Linear", "write an actions/*.yaml file", "a GraphQL action".
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataAppHttpActions]
---

# HTTP actions

An **HTTP action** is a call to an outside service that Metabase sends for a data app: post a Slack message, read a page of Linear projects, call the company's own API. Metabase holds the URL, the credentials and the request. The app sends parameters and gets back only the fields the action declares.

An action is content of the instance: a YAML file in the synced repository, imported with `mb git-sync import`. Using an action in an app's code is separate work: use skill discovery. Pass `--profile <name>` to every `mb` command.

## When to write one

- The app must reach a service outside Metabase: send something to it, or read data that must be minutes old at most.
- A write to a database Metabase connects to is a data action instead. Data that can be an hour old belongs in the warehouse, synced there and read with a query. For both, use skill discovery.
- **One action serves every app.** It belongs to the instance, and every app that calls it lists its entity ID. Reuse one that already makes the call; never write a copy for a second app.
- Use a template when one fits: the file is short, and the template gets Metabase's fixes. Write a request of its own when none fits, or for a call shaped to one app.

## The file

One file per action, in the `actions/` folder at the top of the synced repository, never under `collections/`.

```yaml
name: postSupportMessage
description: Post a message to the support channel
entity_id: 9aKt2LqWm4XzRb7NcV0pE
type: http_action_provider
http_action_provider:
  template: slack/post_message
  config: { channel: C0123456789 }
serdes/meta:
  - model: Action
```

- `entity_id` comes from `mb nano-id`, never invented. Keep it when editing the file: apps list the action by it.
- `name` starts with a letter and holds only letters, digits and underscores. It is unique on the instance, ignoring case, and is the action's key in each app's generated schema: write it in camelCase.
- `type` is `http_action` or `http_action_provider`, and the file holds only the map of that name.
- No `collection_id`, `creator_id`, `model_id`, `public_uuid`, `parameters`, `parameter_mappings` or `visualization_settings`: Metabase computes the parameters from the definition.
- Then run `mb http-action generate <file>` from the repository's root. It checks the file as an import does and rewrites it as Metabase writes it, at `actions/<name in lowercase>.yaml`: remote sync compares exact text, so a hand-written file reads as changed and later edits conflict. Comments go: keep notes in `description`.

## From a template (`http_action_provider`)

```yaml
http_action_provider:
  template: linear/list_issues
  parameters:
    first: { default: 250 }
    include_archived: { hidden: true, default: true }
    project_status_type: { hidden: true, default: planned }
```

- `template` is `provider/template`, from the list below. Never invent one: an unknown template imports, but the action is broken and never runs.
- `config` gives each of the template's config entries a value: a literal, or, in a string entry, text with `{{env.<name>}}`. A required entry needs one.
- `timeout_ms` (1 to 30000) and `sign_identity` replace the template's.
- Nothing else changes: not the request, `result` or `failure_when`. To change those, write a request of its own from the template's definition.

### The shipped templates

To read one in full, open `resources/metabase/actions/providers/<provider>.yaml` in the Metabase source of the instance's version, or the template picker in Data Studio's HTTP actions section. No `mb` command lists them.

**Slack.** Secret slot `slack_bot_token`: a bot token (`xoxb-`) with the `chat:write` scope, from a bot that is a member of the channel, allowed origin `https://slack.com`. Env slot `slack_api_url`, default `https://slack.com/api`.

- `slack/post_message`. Config `channel`, required: the channel's ID, such as `C0123456789`. Parameters `text` (string, required, at most 40000 characters) and `thread_ts` (the `ts` of the message to reply to). Result `ok`, `error`, `channel`, `ts`. No cache. Slack's `ok: false` fails the call with Slack's `error` as its message.

**Linear.** Secret slot `linear_api_key`: a personal API key with Read permission (Settings > Account > Security & Access in Linear); calls see what its user can see. Allowed origin `https://api.linear.app`. Env slot `linear_api_url`, default `https://api.linear.app`.

Each Linear template reads one page, newest first, and caches it for 300 seconds. Its result is `nodes` (`json`, the page's items), `has_next_page` (`boolean`) and `end_cursor` (`string`): pass `end_cursor` as `after` for the next page.

- `linear/list_projects`. Parameters `first` (1 to 50, default 50), `after`, `include_archived` (default false) and `status_type`. Each node: `id`, `name`, `description`, `url`, `icon`, `color`, `status { name type }`, `health`, `progress`, `startDate`, `targetDate`, `createdAt`, `updatedAt`, `completedAt`, `canceledAt`, `lead { id name email }`, the first 10 `teams { id key name }` and `initiatives { id name }`, and the latest update, `projectUpdates.nodes[0]`: `{ id createdAt health body url user { name } }`.
- `linear/list_project_updates`. Parameters `first` (1 to 50, default 50), `after`, `project_id` and `project_status_type`. Each node: `id`, `createdAt`, `updatedAt`, `health`, `body`, `url`, `user { id name email }`, `project { id name url }`.
- `linear/list_issues`. Parameters `first` (1 to 250, default 50), `after`, `include_archived` (default false; a trashed issue is archived, with `trashed: true`), `project_id` and `project_status_type`. Each node: `id`, `identifier`, `title`, `url`, `priority`, `priorityLabel`, `estimate`, `createdAt`, `updatedAt`, `startedAt`, `completedAt`, `canceledAt`, `archivedAt`, `dueDate`, `trashed`, `state { id name type }`, `team { id key name }`, `project { id name }`, `assignee { id name email }`, and the first 10 `labels { id name }`.
- **Filters.** `status_type` and `project_status_type` are one of `backlog`, `planned`, `started`, `paused`, `completed` and `canceled`; `project_id` is a Linear project ID. Each takes one value, and one left out filters nothing: to read planned and started projects, call once for each. Linear has no issue count, so to count a project's issues, page through them filtered by project.

### Secrets and env values

A provider declares slots. A slot reads the instance secret or env value of its own name, unless the action binds it to another: `secrets: { slack_bot_token: slack_bot_token_support }` reads the secret `slack_bot_token_support`. Leave the binding out to read the slot's own name, the usual case; bind only when the instance holds two values for one slot, such as a second Slack workspace. `env` binds the same way, and an env slot with a default needs no value on the instance.

### Narrowing parameters

`parameters` changes the template's parameters by slug, and only narrows them:

- `min` only rises; `max` and `max_length` only fall; `values` keeps some of the template's. `min` and `max` apply to numbers, `max_length` to strings, `values` to enums.
- `required: true` makes a parameter required, and a required one stays so.
- `hidden: true` with a `default` fixes the value: the app can't send it. A parameter the template hides keeps the template's value.
- A list's `min_items` only rises and `max_items` only falls; `items` limits tighten (`items: {max_length: 10}`) and `items.values` keeps some. The item type can't change.
- `default` sets a default within the limits; `name` and `description` relabel it. An unknown slug is refused.

### Cache

A template action keeps the template's cache: 300 seconds for each Linear template, none for Slack.

- `cache: { ttl_seconds: 60 }` lowers it and `cache: false` turns it off. A higher TTL, or a cache on a template without one, is refused. Repeating the template's own TTL changes nothing: leave `cache` out.
- Apps read a cached action as a page renders, and those reads fail once the cache is off, until the app's code changes. For a read that must stay nearly fresh, set `ttl_seconds: 1` instead.

## A request of its own (`http_action`)

```yaml
name: liveProjectLinks
description: A page of planned and started Linear projects with their external links
entity_id: Tg7pW2nKx9LcQ4vRb1ZsM
type: http_action
http_action:
  parameters:
    - { slug: first, type: integer, default: 50, min: 1, max: 50 }
    - { slug: after, type: string }
  secrets: [linear_api_key]
  request:
    method: POST
    url: https://api.linear.app/graphql
    headers:
      Authorization: "{{secrets.linear_api_key}}" # a Linear personal key takes no Bearer
    body:
      type: graphql
      query: |
        query LiveProjectLinks($first: Int!, $after: String) {
          projects(first: $first, after: $after, filter: { status: { type: { in: ["planned", "started"] } } }) {
            pageInfo { hasNextPage endCursor }
            nodes { id externalLinks(first: 50) { nodes { label url } } }
          }
        }
      variables:
        first: "{{params.first}}"
        after: "{{params.after}}" # left out when the app sends none
  response:
    result:
      nodes: { path: data.projects.nodes, type: json }
      has_next_page: { path: data.projects.pageInfo.hasNextPage, type: boolean }
      end_cursor: { path: data.projects.pageInfo.endCursor, type: string }
    cache: { ttl_seconds: 300 }
serdes/meta:
  - model: Action
```

**`parameters`**, a list. Each has a `slug`, the key the app sends (a letter, then letters, digits and underscores), and a `type`: `string`, `integer`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `datetime` (ISO 8601), `enum` with `values`, or `list` with `items: {type, <that type's limits>}`. Optional: `name`, `description`, `required`, `default`, `hidden` (with a `default`, a fixed value), `min` and `max` for numbers, `max_length` for strings (65536 characters without it). A list's items take any type but `boolean` and `list`; `min_items` and `max_items` bound its length, at most 100 without `max_items`. A list sends an array as a whole JSON value (a `json` body value or a `graphql` variable, e.g. `variables: { ids: "{{params.ids}}" }` with `$ids: [String!]` for an `in:` filter), repeats the key as a whole query or form value, and joins its items with commas inside other text. A template's `config` entries can't be lists. Metabase checks every value before the call, so put the service's limits here.

**`secrets` and `env`** list every name the request reads as `{{secrets.<name>}}` or `{{env.<name>}}`. A value is set once per instance and shared by the actions that name it: reuse a template's slot name, such as `linear_api_key`, and one secret serves both. A secret is sent only to the origins the user allows for it. An env value fits what differs between instances, such as an API root.

**`request`:**

- `method`, required: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.
- `url`, required, `http` or `https`. Its scheme and host are literal or come from `{{env.*}}`, never from a parameter: `{{env.crm_url}}/deals/{{params.deal_id}}`.
- `headers`: a map of name to template. Names that differ only in case are refused.
- `query`: a map of name to template, added to any query string in `url`; a name in both is refused. A missing optional value drops its name.
- `body`: `{ type: json, content: <any JSON> }`, `{ type: form, content: { <name>: <template> } }`, `{ type: text, content: <template> }`, `{ type: graphql, query, variables }` (_GraphQL_), or `{ type: none }`, the default. A GET has no body. `Content-Type` follows the type unless a header sets it.
- `timeout_ms`: 1 to 30000, default 10000.
- `sign_identity: true` sends `X-Metabase-Identity`, a JWT about the viewer signed with the instance's JWT SSO secret. It needs JWT SSO, and the service's origin among those that receive the identity. Any holder of that secret can sign in to Metabase as anyone, so send it only to a service that already holds it.

### Placeholders

- `{{params.<slug>}}`: a parameter's value, its default applied.
- `{{user.id}}`, `{{user.email}}`, `{{user.first_name}}`, `{{user.last_name}}`, `{{user.groups}}`: the viewer.
- `{{env.<name>}}`, `{{secrets.<name>}}`: the instance's values of the names the action lists.
- `{{request.id}}`: an idempotency key, one per submission, the same when the app resends it.
- `{{app.slug}}`, `{{app.entity_id}}`: the calling app. `{{action.entity_id}}`: the action.

Rules:

- `[[ ... ]]` is an optional block, dropped when a placeholder in it has no value. It must hold a placeholder.
- An unset `env` or `secrets` name fails the call, even in an optional block. Outside one, a missing parameter fails it too, and any other missing value (a viewer's `user.last_name`) is empty.
- Values in the URL and `query` are URL-encoded, except `env` and `secrets` before the URL's first `?`, which go in as they are, for a base URL or a secret path.
- In a `json` body or GraphQL `variables`, a string that is one placeholder alone (`"{{params.count}}"`) keeps the value's type, and a missing optional value drops its key. In longer text, a list such as `user.groups` is joined with commas.
- A value is never read as a template: a viewer who sends `{{secrets.x}}` sends that text.
- **Literal braces.** `\{{` is the text `{{`, and `\[[` is `[[`; `\\{{params.n}}` is a backslash, then the value. A lone `}}` or `]]` is text already; a lone `{{` or `[[` is refused. In YAML, plain, single-quoted and block (`|`) strings keep the backslash (`text: 'Use \{{name}} as is'`); a double-quoted one needs `"\\{{"`.

### The response

```yaml
response:
  success_status: [200, 201] # default: any 2xx
  error_message: error.message # the message's path in an error body
  failure_when: [{ path: ok, equals: false }]
  result:
    id: string # the top-level field `id`
    stage: { path: deal.stage.name, type: string }
  cache: { ttl_seconds: 300 }
```

- `result` holds the only fields that reach the app. A type alone reads the top-level field of that name; `{ path, type }` reads a path. Types: `string`, `integer`, `number`, `boolean`, `json` (any value) and `enum` with `values`. A field the response lacks is left out; without `result` the app gets `{}`.
- A path is `a.b`, `a[0]` or `a['x.y']`: no `a.0`, wildcards or filters.
- `error_message` is the path of the message the viewer sees. When it finds nothing, a short text body is shown, or "The request failed with status N".
- `failure_when` fails a success status when any condition matches: `{ path }` on a value that isn't empty (missing, null, `false`, `""`, `[]` and `{}` are empty; `0` isn't), `{ path, equals: <JSON value, not null> }`, or `{ path, absent: true }` on a missing or null value. The app gets `upstream-rejected` with the `error_message`. `[]` means none.
- A response over 2 MB fails (`upstream-response-too-large`).
- `cache: { ttl_seconds: <1 to 3600> }` keeps a success's `result` that long, shared by viewers unless the request names the user (`{{user.*}}`) or sends the identity. A failure is never kept. An app reads an action as a page renders only when it caches, so give every read a cache.
- Only a read may cache: a cache is refused with `{{request.id}}` in the request, on `PUT`, `PATCH` and `DELETE`, and on a GraphQL `mutation` or `subscription`.

### GraphQL

- `body: { type: graphql, query, variables }` sends `{"query": ..., "variables": ...}` as JSON.
- `query` is sent as written: nothing in it is a placeholder or needs a backslash, and a `{{params.x}}` in it is refused. Values go in as GraphQL variables (`$first`), filled from `variables` as a `json` body is.
- An optional parameter with no value drops its variable, and GraphQL then leaves out the argument or input field that reads it: `filter: { project: { id: { eq: $projectId } } }` filters nothing without a `project_id`.
- By default a response with `errors` fails, partial `data` included, with `errors[0].message` as the message. To take partial data, set `failure_when: [{ path: data.projects, absent: true }]` (the query's root field) and add `errors: { path: errors, type: json }` to `result`. An action's own `failure_when` replaces the default, so list `{ path: errors }` in it beside other conditions.

**Check a query without a key** (optional). A service that checks a query before the key says whether it is valid. Linear answers 400 for an invalid query and 401 for a valid one:

```bash
mkdir -p ./.scratch
cat > ./.scratch/query.graphql <<'EOF'
query Check($first: Int!) { projects(first: $first) { nodes { id externalLinks(first: 50) { nodes { url } } } } }
EOF
jq -n --rawfile query ./.scratch/query.graphql '{query: $query, variables: {first: 1}}' \
  | curl -s -w '\n%{http_code}\n' -H 'Content-Type: application/json' --data @- https://api.linear.app/graphql
```

401: the query is valid. 400: `errors[0].message` names the problem; fix it and check again. Send no key.

**Cost.** The check proves only that a query is valid; a service can still refuse it for its cost, which Linear counts only once a key is sent. Linear refuses a query over 10,000 points and counts nested lists at about twice its documented rules: one query was refused at 40 projects a page and answered at 22. So size each page with the key: test the action at a page size (_Write, import, hand over_), read its cost in Linear's `X-Complexity` response header, halve the size after a refusal, and set `max` well below the largest page answered. Every test spends the service's quota.

## What an import refuses

A file that breaks a rule fails its import, named: `The HTTP action "<name>" is invalid: <path>: <message>; ...`. `mb http-action generate`, and `mb http-action test --file` without the name rules, answer with the same messages before an import. Both refuse an unknown template, which an import keeps as broken; `generate` refuses a key an import would drop. Every message you can meet: `references/import-errors.md` (`mb skills get http-action --full`, or `mb skills path http-action` and read the file).

## Paged reads

Each call reads one page, and every viewer who opens the app reads every page of each source it shows. Each viewer may make 60 calls a minute that reach the service and 120 HTTP-action calls a minute, cached answers included; past either, a call gets 429 `too-many-requests` with `Retry-After`. The service has its own limit, usually per key and so shared by all viewers (Linear's is); its rate-limit headers, which a test shows, give it and what is left, and its 429 reaches the app the same way. So a full load must stay well under those:

- **Filter on the server**: pass the template's filters (`status_type`, `project_id`, `project_status_type`), or write the filter into your own query. Never read everything for the app to filter.
- **Take the largest page the service allows**, under 2 MB and its cost limit, which a test finds (_GraphQL_): `first` up to 50 for Linear projects and updates, 250 for issues.
- **Count the calls**: rows divided by page size, for each source a page reads. A workspace's 40,000 Linear issues are 160 calls of 250; filter them by project. More than about 40 pages per load is a design smell: filter harder, read fewer fields, or move the data to the warehouse.
- **Paging backwards** (`last`, `before`): check that pages don't overlap. Linear returns a `last` page in reverse, so `before` is the page's `endCursor` (its last node's cursor), not `startCursor`.
- **Cache every read**, so a second load within the TTL costs the service nothing.

## Write, import, hand over

1. Look in `actions/*.yaml` for an action that already makes the call.
2. Mint the ID with `mb nano-id`, write `actions/<name in lowercase>.yaml`, and run `mb http-action generate` on it until it passes (_The file_).
3. Optionally, check a GraphQL query without a key (_GraphQL_), or run the file before an import with `mb http-action test --file actions/<name>.yaml --params '<json>' --profile <name>`: it calls the service, so it needs its secrets (step 7), and a write writes (step 8).
4. `mb git-sync is-dirty --profile <name> --json`: export what it reports first, or the import refuses (use skill discovery for git sync). Then `git pull --ff-only` in the repository.
5. Commit the file to the branch the instance syncs, push, and run `mb git-sync import --profile <name>`. A refused file fails the import with its message: fix it, commit, push, import again.
6. Check it: `mb eid --model action <entity_id> --profile <name> --json` gives its numeric ID, and `mb data-action get <id> --full --json --profile <name>` shows the definition and its `status`: `ok`, `needs-setup` with the names not set yet, or `broken`.
7. Tell the user what to set in Data Studio > HTTP actions:
   - **Secrets**: each secret the action reads that isn't set, by name, with its allowed origins, each with its scheme (`https://api.linear.app`): a template slot's is listed above; otherwise it is the origin of the URL.
   - **Variables**: each env value without a default, by name, and what it holds.
   - With `sign_identity`: the service's origin under "Origins that receive the identity" on the Secrets page, and JWT SSO set up.

   Never set a secret or env value yourself, and never ask for a secret in the chat.

8. Once they are set, test it with an admin's profile: `mb http-action test <entity_id> --params '<json>' --profile <name>` (`--` before an ID starting with `-`), or the user runs it from its Test tab (Data Studio > HTTP actions). An app gets only the error's code and one message (`errors[0].message` for GraphQL). A test shows the whole failure, secrets masked: the request as sent, the response's status and headers (Linear's `X-Complexity`), and what the app gets; `--json` adds the bodies (a GraphQL error's `extensions`). Over `--max-bytes` it cuts the response body, then the result, to a prefix marked `cut` with its full size, enough to write `result` paths, and keeps the rest; `--max-bytes 0` prints it all, in a new call. A test always calls the service, cache or not, and a write writes: test a write only when the user agrees, with values they chose.
9. For each app that calls it, add its `entity_id` to `allowed_actions` in `data_apps/<slug>/data_app.yaml`, one per line, sorted in byte order (as `LC_ALL=C sort` sorts), then commit, push and import:

   ```yaml
   allowed_actions:
     - 9aKt2LqWm4XzRb7NcV0pE
     - Tg7pW2nKx9LcQ4vRb1ZsM
   ```

## Change or remove

- Edit the file, rerun `mb http-action generate`, and import; keep its `entity_id`. A new `name` renames the action's key in each app's generated schema, and new parameters or result fields change what apps send and read: tell whoever builds the apps. Each app sees the change only after an import of its own (use skill discovery).
- Deleting the file deletes the action at the next import, and every app that lists it shows an error instead of opening until its `allowed_actions` drops the ID. Find them first: `grep -l <entity_id> data_apps/*/data_app.yaml`.
- Never write a secret, token or password in a file: list its name and let the user set the value.
