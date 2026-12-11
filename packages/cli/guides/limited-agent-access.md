---
title: "Give an agent limited access"
summary: "Give an agent an API key that reaches only what it needs, and keep All Users from granting it more."
---

Metabase puts every API key in All Users as well as in the key's own group, and a request made with the key gets the more permissive access of the two. A new group also starts with data permissions based on the All Users group's. So a limited key needs All Users restricted too, not only its own group. Steps 1, 3 and 6 run under an admin profile, named `admin` below, and step 2 needs an admin in the Metabase UI.

1. Create a group for the agent with [`mb group create`](../group.md#mb-group-create) and note its `id`.
2. In **Admin** > **Permissions**, grant the group only what the agent needs, for example view access to one collection and, on one database, **View data** "Can view" with **Create queries** "Query builder only". For native SQL, set **Create queries** to "Query builder and native". Every person is in All Users too, so first give people the access they need through other groups. Then, on every database and collection, give All Users and the agent's group no more than the agent may have.
3. Create a key in the group with [`mb api-key create`](../api-key.md#mb-api-key-create), never in Administrators (`group_id` 2), and pipe its `unmasked_key` straight into a profile named `agent` with [`mb auth login`](../auth.md#mb-auth-login), so the key is never printed. Store that profile where the agent runs, under its own OS user or in a container, with `agent` as its only profile and `MB_API_KEY` unset. If the login fails, delete the key as in step 6.
4. Run the agent with `MB_PROFILE=agent`, or tell it to pass `--profile agent`. The server limits the key, not the machine: an agent that can reach another profile or an `MB_API_KEY` can use those credentials instead.
5. Expect a permission error (HTTP 403) from commands that need an admin, for example `mb lint`, `mb setting list`, `mb setting get` and `set` on an admin-only setting, `mb worktree`, `mb workspace`, `mb api-key`, and `mb group`. The CLI prints the server's message, `You don't have permissions to do that.`, and exits with code 1. Under `--json` the error's `category` is `http`. The lint stage of `mb ci run` stops with `ci.lint-forbidden`.
6. To revoke access, find the key's `id` with [`mb api-key list`](../api-key.md#mb-api-key-list) and delete the key with [`mb api-key delete`](../api-key.md#mb-api-key-delete).

```sh
mb group create --profile admin --body '{"name":"Agents"}' --json
mb api-key create --profile admin --body '{"name":"agent","group_id":<id>}' --json \
  | jq -r .unmasked_key \
  | mb auth login --profile agent --api-key - --url https://m.example.com
MB_PROFILE=agent <agent-command>
mb api-key list --profile admin
mb api-key delete <key-id> --yes --profile admin
```

Agents that speak MCP rather than run a CLI can use Metabase's own MCP server at `/api/metabase-mcp`. Its OAuth scopes limit what they can do.
