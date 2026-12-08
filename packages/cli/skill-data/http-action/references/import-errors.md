# What an import refuses

Each message follows `The HTTP action "<name>" is invalid: <path>: ` (`The HTTP action is invalid: <path>: ` in a draft test, `mb http-action test --file`). They are in the Metabase source, under `enterprise/backend/src/metabase_enterprise/`: `http_actions/definition.clj` and `parameter.clj`, and `http_request/render.clj`; each map's fields, in `http_actions/schema.clj` and `http_request/schema.clj`. The ones you can meet:

- `must start with a letter and hold only letters, digits and underscores` (a name or slug)
- `An HTTP action named <name> already exists.` (on its own, without the prefix)
- `These placeholders aren't declared in secrets: {{secrets.<name>}}.` (or `parameters`, `variables`); `Unknown placeholder {{user.name}}.`
- `min_items can't be more than max_items.` (or `than 100 without max_items`); `Each parameter needs its own slug: <slug>.`; `A hidden parameter needs a default.`
- `The scheme and host of the URL must be literal or come from variables.`; `The URL must be an http or https URL with a host.`; `A path segment of the URL can't be . or ..`
- `A GET request can't have a body.`; `Header names can't differ only in case: <names>.`; `The URL's query string already has <name>.`
- `The query is sent as written, so it can't hold {{params.<slug>}}. Pass values as $name through variables.`; `The query isn't valid GraphQL: <the parser's message>`
- `Invalid template "<text>": Invalid query: found '[[' or '{{' with no matching ']]' or '}}'` (a lone `{{` or `[[`), and `... [[...]] clauses must contain at least one '{{...}}' clause.`
- `A request that sends {{request.id}}, an idempotency key, can't cache its result.`; `A PUT request writes, so it can't cache its result.`; `A GraphQL mutation or subscription writes, so it can't cache its result.`
- `Only a template uses {{config.*}} placeholders.`; `An HTTP action computes its parameters from its definition.` (top-level `parameters`); `An HTTP action has no model.`; `An HTTP action can't be made public.`
- Template actions: `max can only lower the template's 50.` (and `min can only raise`, `max_length can only lower`, `values can only keep some of the template's`), `min_items can only raise the template's 0.`, `max_items can only lower the template's 100.`, `items.max_length can only lower the template's 50.` (and `items.min can only raise`, `items.max can only lower`, `items.values can only keep some of the template's: a, b.`), `The template requires this parameter.`, `The template hides this parameter, which fixes its value.`, `The template has no parameter <slug>.` (or `config entry`), `The provider has no secret slot <slot>.` (or `variable slot`), `This config entry needs a value.`, `ttl_seconds can only lower the template's 300.`, `The template doesn't cache its result, so an action that uses it can't.`
- `mb http-action generate` only: `An HTTP action file has no <key>.` (a key an import would drop), `An HTTP action file needs an entity_id.`, `Collection "<entity_id>" isn't on this instance yet. Import the repository with it first: the file's path depends on it.`

An unknown template is the exception: the action imports, broken until the template exists. `generate` and a draft test refuse it: `The template <id> is unknown.`
