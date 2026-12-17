# A service of its own

When neither a built-in service nor a file under `services/` is for the backend, write `services/<name in lowercase>.yaml` (`_` for spaces) at the repository's root:

```yaml
name: CRM
description: The CRM's REST API, called with an API token
entity_id: cRmSeRvIcE0ExAmPlE0x1
secrets:
  - name: crm_api_token
    description: An API token, from the CRM's admin settings
    allowed_hosts: [https://crm.example.com]
variables:
  - name: crm_base_url
    description: The CRM's root URL
    default: https://crm.example.com
request:
  url: "{{variables.crm_base_url}}/api/v2"
  headers:
    Authorization: "Bearer {{secrets.crm_api_token}}"
response:
  error_message: error.message
  cache: { ttl_seconds: 300 } # its reads may keep a result; leave it out for a service that only writes
serdes/meta:
  - model: HttpService
```

- `entity_id` comes from `mb nano-id`; `name` is unique on the instance, ignoring case.
- `secrets` gives each secret the service and its actions use a `description` saying where the user gets it and `allowed_hosts`, the origins (`scheme://host[:port]`) it may go to, that of `request.url`; `variables` gives each variable a `description` and maybe a `default`. The lists only add details.
- `request.url` is the root each action's `path` follows: scheme and host literal or from `{{variables.*}}`, no query or fragment. `headers` holds what every call sends; `timeout_ms` applies to actions without their own. No `{{params.*}}`: parameters belong to actions.
- `sign_identity: true` sends `X-Metabase-Identity` with every call of its actions, which can't turn it off or on: a JWT about the viewer signed with the instance's JWT SSO secret (JWT SSO must be on). The service verifies it with that secret and checks its `aud`, `htm` and `htu` claims against the request. Any holder of the secret can sign in to Metabase as anyone: send it only to a service that already holds it.
- `response` holds the defaults of its actions (the skill's _The response_). `cache: {ttl_seconds}` (1 to 3600) lets them keep a result: without it, none can. A service that caches can't use `{{request.id}}`.
- Then run `mb serialization lint --folder .` and `mb serialization normalize --folder services`, and write back what normalize gives: the file as Metabase writes it, comments gone (keep notes in `description`). The import checks the service's definition, naming what it refuses.
