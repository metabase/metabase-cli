---
title: "Give an agent limited access"
summary: "Give an agent an API key that reaches only what it needs, and keep All Users from granting it more."
---

Metabase puts every API key in All Users as well as in the key's own group, and a request made with the key gets the more permissive access of the two. A new group also starts with data permissions based on the All Users group's. So a limited key needs All Users restricted too, not only its own group. Steps 1, 3 and 6 run under an admin profile, named `admin` below, and step 2 needs an admin in the Metabase UI.

1. Create a group for the agent with [`mb group create`](../group.md#mb-group-create) and note its `id`.
2. In **Admin** > **Permissions**, grant the group only what the agent needs, for example view access to one collection and, on one database, **View data** "Can view" with **Create queries** "Query builder only". For native SQL, set **Create queries** to "Query builder and native". Every person is in All Users too, so first give people the access they need through other groups. Then, on every database and collection, give All Users and the agent's group no more than the agent may have. Where the instance has application permissions, also set **Subscriptions and Alerts** to "No" for All Users on the **Application** tab, or the key can email out what it reads. Without that tab, the agent can create alerts that send the results it can read to any email address.
3. Create a key in the group with [`mb api-key create`](../api-key.md#mb-api-key-create), never in Administrators (`group_id` 2), and pipe its `unmasked_key` straight into a profile named `agent` with [`mb auth login`](../auth.md#mb-auth-login), so the key is never printed. Run the `mb auth login` end of the pipe as the agent's own OS user, as in `… | sudo -H -u <agent-user> env MB_CLI_DISABLE_KEYRING=1 mb auth login …`, or inside the agent's container. The CLI saves the profile in that user's `$XDG_CONFIG_HOME/metabase-cli` (by default `~/.config/metabase-cli`). It keeps the key in that user's OS keychain. When no keychain is available, or `MB_CLI_DISABLE_KEYRING=1` is set, it writes the key as plaintext to `profiles.json` in the same directory. On Linux without a Secret Service, such as a headless server, log in with `MB_CLI_DISABLE_KEYRING=1`: there the keychain library falls back to the kernel's key store, which is in memory, so the key would be gone after a reboot with no warning. Give the agent `agent` as its only profile and leave `MB_API_KEY` unset. If the login fails, delete the key as in step 6. If the agent runs as your own OS user, create and store the key in one command with `--save-as-profile agent` instead, and start the agent where `MB_API_KEY` is unset, since it overrides the profile. That agent can still use your other profiles, such as `admin`: the metabase-cli skill tells it to stay on `MB_PROFILE`, but nothing on the machine stops it.
4. Run the agent with `MB_PROFILE=agent`, or tell it to pass `--profile agent`. The server limits the key, not the machine: an agent that can reach another profile or an `MB_API_KEY` can use those credentials instead.
5. Expect a permission error (HTTP 403) from commands that need an admin, for example `mb lint`, `mb setting list`, `mb setting get` and `set` on an admin-only setting, `mb worktree`, `mb workspace`, `mb api-key`, and `mb group`. The CLI prints the server's message, such as `You don't have permissions to do that.` in English, and exits with code 1. Under `--json` the error's `category` is `http`. The lint stage of `mb ci run` stops with `ci.lint-forbidden`.
6. To revoke access, find the key's `id` with [`mb api-key list`](../api-key.md#mb-api-key-list) and delete the key with [`mb api-key delete`](../api-key.md#mb-api-key-delete).

```sh
mb group create --profile admin --body '{"name":"Agents"}' --json
mb api-key create --profile admin --body '{"name":"agent","group_id":<id>}' --json \
  | jq -r .unmasked_key \
  | MB_CLI_DISABLE_KEYRING=1 mb auth login --profile agent --api-key - --url https://m.example.com   # this end as the agent's OS user
mb api-key create --profile admin --body '{"name":"agent","group_id":<id>}' --save-as-profile agent   # as your own OS user
MB_PROFILE=agent <agent-command>
mb api-key list --profile admin
mb api-key delete <key-id> --yes --profile admin
```

<!-- requires: mcpServer -->

Agents that speak MCP rather than run a CLI can use Metabase's own MCP server at `/api/metabase-mcp`. Approve its connection as a user limited the same way as the key above, never as an admin.

<!-- /requires -->

<!-- requires: mcpServerOAuthOnly -->

The MCP server takes only OAuth tokens, never an API key, so the agent acts as the user who approved the connection and sees what that user sees. The OAuth scopes only choose which tools the agent may call.

<!-- /requires -->
