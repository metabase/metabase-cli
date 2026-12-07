# What an import refuses

A file that breaks a rule fails its import, named: `The HTTP action "<name>" is invalid: <path>: <message>; ...`. `mb http-action generate` answers with the import's own messages, and a test of the file as a draft (`mb http-action test --file`) with the same messages as `The HTTP action is invalid: ...`, without the name rules. The messages are in the Metabase source, `src/metabase/actions/http.clj` and `src/metabase/http_request/render.clj`; each map's fields, in `src/metabase/actions/schema.clj` and `src/metabase/http_request/schema.clj`. The ones you can meet:

- `must start with a letter and hold only letters, digits and underscores` (a name or slug)
- `An HTTP action named <name> already exists.`
- `These placeholders aren't declared in secrets: {{secrets.<name>}}.` (or `parameters`, `env`); `Unknown placeholder {{user.name}}.`
- `min_items can't be more than max_items.`; `Each parameter needs its own slug: <slug>.`; `A hidden parameter needs a default.`
- `The scheme and host of the URL must be literal or come from env values.`; `The URL must be an http or https URL with a host.`
- `A GET request can't have a body.`; `Header names can't differ only in case: <names>.`; `The URL's query string already has <name>.`
- `The query is sent as written, so it can't hold {{params.<slug>}}. Pass values as $name through variables.`
- `Invalid template "<text>": Invalid query: found '[[' or '{{' with no matching ']]' or '}}'` (a lone `{{` or `[[`), and `... [[...]] clauses must contain at least one '{{...}}' clause.`
- `A request that sends {{request.id}}, an idempotency key, can't cache its result.`; `A PUT request writes, so it can't cache its result.`; `A GraphQL mutation or subscription can't cache its result. Rename anything else named so.`
- `Only a template uses {{config.*}} placeholders.`; `An HTTP action computes its parameters from its definition.` (top-level `parameters`)
- Template actions: `max can only lower the template's 50.` (and `min can only raise`, `max_length can only lower`, `values can only keep some of the template's`), `min_items can only raise the template's 0.`, `max_items can only lower the template's 100.`, `items.max_length can only lower the template's 50.` (and `items.min can only raise`, `items.max can only lower`, `items.values can only keep some of the template's: a, b.`), `The template requires this parameter.`, `The template hides this parameter, which fixes its value.`, `The template has no parameter <slug>.` (or `config entry`), `The provider has no secret slot <slot>.` (or `env slot`), `This config entry needs a value.`, `ttl_seconds can only lower the template's 300.`, `The template doesn't cache its result, so an action that uses it can't.`

An unknown template is the exception: the action imports, broken until the template exists. A draft test refuses it: `The template <id> is unknown.`
