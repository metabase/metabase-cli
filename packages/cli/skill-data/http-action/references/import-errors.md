# What an import refuses

Each message follows `The HTTP action "<name>" is invalid: <path>: ` (`The HTTP action is invalid: <path>: ` in a draft test, `mb http-action test --file`), or `The HTTP service "<name>" is invalid: <path>: ` for a service. They are in the Metabase source, under `enterprise/backend/src/metabase_enterprise/`: `http_actions/definition.clj`, `resolve.clj` and `parameter.clj`, and `http_request/render.clj` and `service.clj`; each map's fields, in `http_actions/schema.clj` and `http_request/schema.clj`. The ones you can meet:

- `must start with a letter and hold only letters, digits and underscores` (a name or slug)
- `These placeholders aren't declared in parameters: {{params.<slug>}}.`; `Unknown placeholder {{user.name}}.`
- `min_items can't be more than max_items.` (or `than 100 without max_items`); `Each parameter needs its own slug: <slug>.`; `A hidden parameter needs a default.`
- `must be empty or start with a single /, and hold no ? or #` (the `path`); `A path segment of the URL can't be . or ..`
- `A GET request can't have a body.`; `Header names can't differ only in case: <names>.`; `The header name <name> isn't an HTTP token.`; `The value of the header <name> can't contain a line break.`
- `The query is sent as written, so it can't hold {{params.<slug>}}. Pass values as $name through variables.`; `The query isn't valid GraphQL: <the parser's message>`
- `Invalid template "<text>": Invalid query: found '[[' or '{{' with no matching ']]' or '}}'` (a lone `{{` or `[[`), and `... [[...]] clauses must contain at least one '{{...}}' clause.`
- `A request that sends {{request.id}}, an idempotency key, can't cache its result.`, `A PUT request writes, so it can't cache its result.` and `A GraphQL mutation or subscription writes, so it can't cache its result.`, each followed in an action by `Set the action's cache to false to keep no result.`
- `ttl_seconds can only lower the service's 300.`; `The service doesn't cache its result, so its actions can't.`
- `An HTTP action computes its parameters from its definition.` (top-level `parameters`); `An HTTP action has no model.`; `An HTTP action can't be made public.`
- `mb data-app generate-actions` and a draft test only: `The service of this HTTP action is missing.` (`http_action.service`), which an import takes, keeping the action broken until the service comes.
- `mb data-app generate-actions` only, each after `These HTTP action definitions are invalid:` and the export's name: `A pull would drop <keys>.` (a key an import would drop), `An HTTP action definition needs an entity_id.` and `The definition isn't an HTTP action: its type isn't http_action.`; after `These HTTP actions would share a file:`, `Its file, <name>, is another action's too.`
- A service: `A service can't use {{params.*}}: only its actions can.`; `The scheme and host of the URL must be literal or come from variables.`; `The URL must be an http or https URL with a host.`; `The URL of a service has no query or fragment: its actions add them.`; `Each name is listed once, ignoring case: <name>.` (`secrets` or `variables`); `must be an origin, scheme://host[:port], with scheme http or https and no path` (an `allowed_hosts` entry); `A service named <name> already exists.` and `The built-in service "<name>" can't be changed.` (a file with a built-in's entity ID), each on its own.
