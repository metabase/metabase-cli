# Secrets and variables

A service's secrets and variables belong to each instance: set them with the user on every instance the app runs on. Pass `--profile <name>` to every command, ask the user before each change, and never print a value back. Never invent a value, never set one the user didn't give for it, and never write one in a file you commit.

`mb http-service values <service> --profile <name>` (its name, entity ID or id) lists each secret and variable that the service lists or that it or its imported actions use, never with its value: `set` or not, a secret's `allowed_hosts`, a variable's `default`, and its Data Studio page (`url`).

## Enter a value

For each one an action uses that isn't set and has no default, say what it holds (its `description`) and ask the user how they want to enter it:

- **In `.env.local`** at the repository root, so the value stays on their machine. First check that git ignores the file: `git check-ignore -q .env.local` fails when it doesn't, and then add `.env.local` to `.gitignore`. Ask for the name of the variable that will hold the value, offering one such as `LINEAR_API_KEY`, and use exactly the name the user gives: never one that starts with `DATA_APP_PUBLIC_`, which an app's build hands to every viewer, or `MB_`, which `mb` reads itself. The user writes the line `<NAME>=<value>` in the file: never open, read, print or source it. Once they say it's saved, Node loads the file for `mb`: `node --env-file=.env.local "$(command -v mb)" http-service set-value <service> --secret <name> --from-env <NAME> --profile <name>`.
- **In Data Studio.** Open its `url` in the browser (`open`, or `xdg-open` on Linux) for the user to enter it there.
- **Typed in the chat.** For a secret, first say plainly that this isn't secure: the value stays in this conversation and its logs. Set it once the user agrees, piped on stdin, never as an argument: `printf '%s' '<value>' | mb http-service set-value <service> --secret <name> --allowed-host <origin> --profile <name>` (`printf` is a shell builtin, in no process list; write each `'` in the value as `'\''`).

A variable takes `--variable <name>` in place of `--secret <name>`. A secret is sent only to its allowed origins: show them to the user before it's set. `set-value` takes those the service lists for it, and refuses without them until `--allowed-host <origin>[,<origin>...]` names them. `set-value` also creates a name that nothing uses yet, such as one that only an action not yet imported uses, which `values` doesn't list and which has no Data Studio page yet: it warns that nothing uses the name and lists the names the service has, which shows a misspelled one.

## Check before going on

Whichever way the values were entered, and however many services the work uses, check that every one is set before going on, from what `mb` says and never from a value:

- `mb http-service list --profile <name> --json` gives each service's `status` and `status_reasons`: `needs-setup` names the secrets and variables that aren't set: enter them (_Enter a value_) and run it again. When the service sends the identity (`sign_identity`), it also says when JWT SSO isn't set up, which the user sets up in Metabase's admin settings. After the import, `mb data-action get <id> --full --json` gives each action's own `status`.
- For a new service that no action calls yet, `values` shows `set: true` for each secret, and for each variable without a `default`.

## Change a value

Change a value only when the user asks to. A rename, an unset or a delete needs a name that is stored, and refuses a name that only uses have, which isn't set.

- **A new value**: run `set-value` again with `--overwrite`, the value entered as in _Enter a value_. New origins for a secret go with `--allowed-host <origin>[,<origin>...]`, and Metabase takes them only with its value, so ask the user for it again.
- **A new name**: `mb http-service rename-value <service> --secret <name> --to <new name>` (`--variable <name>` for a variable) keeps the value, and a secret its origins, as when a placeholder's name changes or a value was set under a misspelled name. What uses the old name sees it as not set, and `values` lists the old name, not set, while something uses it.
- **Unset a variable**: `mb http-service unset-value <service> --variable <name>` removes its value, so its service's `default` applies, or, without one, a call that uses it fails until it is set again. A secret has no unset: delete it.
- **Delete**: `mb http-service delete-value <service> --secret <name> --yes` (`--variable <name>` for a variable) deletes it with its value. What uses its name sees it as not set: a variable's `default` applies, and a call that needs a secret fails until it is set again. `values` lists the name, not set, while something uses it.
- **Delete a service**: first delete its actions or point them at another service, then delete its file and import. The import deletes the service even while actions use it, which then break, and each instance deletes its secrets and variables with their values.
