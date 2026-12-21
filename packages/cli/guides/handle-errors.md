---
title: "Handle errors in a script"
summary: "What a command's exit code means, how a failure prints as JSON, which error codes to branch on, and how to see the detail of a failure."
---

A command that fails exits with a code other than `0` and writes its error to stderr. Stdout holds only the command's output, so a script can read the two apart.

## Check the exit code

| Code  | Meaning                                                                                                                                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | The command succeeded.                                                                                                                                                                                                                                        |
| `1`   | The command ran and failed: Metabase couldn't be reached or refused the request, a JSON body failed validation, a run or a test failed, or the server applied a write only in part.                                                                           |
| `2`   | The CLI refused the command: an invalid flag or argument, no login, a prompt with no terminal to ask on, or a server without a feature the command needs. Also a problem on your machine, such as git missing or failing, or a run log that can't be written. |
| `130` | Ctrl+C interrupted the command or cancelled a prompt.                                                                                                                                                                                                         |

[`mb auth login`](../auth.md#mb-auth-login) exits `2` when it can't reach the server or its credential check fails, whatever the error code, and also when Ctrl+C interrupts that check.

## Read the error as JSON

When the output is JSON, the error is JSON too. Output is JSON with `--json` or `--format json`, and when stdout isn't a terminal and you don't pass `--format text`. The error is one line when stderr isn't a terminal, and spreads over several lines when it is:

```json
{
  "ok": false,
  "error": {
    "category": "network",
    "code": "network.unreachable",
    "message": "Could not reach Metabase: Unable to connect. Is the computer able to access the url? (ConnectionRefused)",
    "remedies": [],
    "exitCode": 1
  }
}
```

- `category` is the broad kind of failure, which sets the exit code.
- `code` is stable. Branch on it and not on `message`, whose wording can change.
- `message` is the text that a person reads. It ends with the lines of `remedies`.
- `remedies` holds the next steps that the CLI suggests, one string for each.
- `exitCode` is the code that the command exits with.

Two kinds of mistake print differently:

- An unknown command, or a command group named without one of its commands, is JSON only with `--json` or `--format json`.
- An invalid `--format` value, or `--json` with `--format text`, is always text.

Stderr can also hold notices and warnings, each a line of text, so pick the error's line before you parse it:

```sh
if ! mb card get <card-id> --json > card.json 2> error.log; then
  code=$(grep '^{"ok":false' error.log | jq -r '.error.code')
  echo "mb failed: $code" >&2
fi
```

## Branch on the error code

| Error code                             | Meaning                                                                                                                                                                                                                                                                                                    | Exit                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `usage.unknown-command`                | The command path names no command.                                                                                                                                                                                                                                                                         | `2`                                                                                                     |
| `usage.unknown-flag`                   | The command doesn't declare the flag.                                                                                                                                                                                                                                                                      | `2`                                                                                                     |
| `usage.missing-argument`               | A required argument or flag is missing, a flag that needs another was given without it, or a prompt was needed while stdin wasn't a terminal.                                                                                                                                                              | `2`                                                                                                     |
| `usage.invalid-value`                  | An argument or flag value that the command refuses, an extra positional, or any other invalid input that the CLI checks before sending. Also any configuration error that the CLI doesn't classify further, including a browser login that timed out or was denied.                                        | `2`                                                                                                     |
| `usage.conflicting-flags`              | Flags that can't be combined, or a value flag given more than once.                                                                                                                                                                                                                                        | `2`                                                                                                     |
| `auth.not-logged-in`                   | No credential resolves for the profile, or its OAuth login can't be refreshed.                                                                                                                                                                                                                             | `2`                                                                                                     |
| `auth.rejected`                        | Metabase rejected the credential (HTTP 401).                                                                                                                                                                                                                                                               | `1`                                                                                                     |
| `auth.forbidden`                       | Metabase refused the request for this user (HTTP 403), or the CLI refused it before sending because the user can't read what it needs, such as git-sync's tracked branch, which only admins see.                                                                                                           | `1`, or `2` when refused before sending                                                                 |
| `auth.profile-refreshed`               | A command that only read, a query that Metabase serves over POST included, failed on a server that changed since the profile's last probe, and the profile holds the fresh probe. Retry once.                                                                                                              | `1`                                                                                                     |
| `auth.profile-refreshed-maybe-applied` | As `auth.profile-refreshed`, for a command that also sent a write. The write may have landed even when a later read is what failed, so check before you retry.                                                                                                                                             | `1`                                                                                                     |
| `server.feature-missing`               | The server lacks a feature or a premium token feature that the command needs, or is too new for it.                                                                                                                                                                                                        | `2`                                                                                                     |
| `server.version-too-old`               | The command needs a newer Metabase major.                                                                                                                                                                                                                                                                  | `2`                                                                                                     |
| `server.route-missing`                 | The server doesn't serve the endpoint (an unrouted 404), even where its version should, as on a pre-release build.                                                                                                                                                                                         | `1`, or `2` when the failed call needs a server feature and the server is a release inside `knownRange` |
| `server.no-matching-sdk`               | No published Embedding SDK matches the server's version: a development build, or a major that npm has no tag for.                                                                                                                                                                                          | `2`                                                                                                     |
| `http.not-found`                       | The requested item doesn't exist (HTTP 404).                                                                                                                                                                                                                                                               | `1`                                                                                                     |
| `http.conflict`                        | The request conflicts with existing state (HTTP 409).                                                                                                                                                                                                                                                      | `1`                                                                                                     |
| `http.rate-limited`                    | The server is rate limiting requests (HTTP 429).                                                                                                                                                                                                                                                           | `1`                                                                                                     |
| `http.redirect`                        | The server answered with a redirect, usually a wrong URL or scheme.                                                                                                                                                                                                                                        | `1`                                                                                                     |
| `http.client-error`                    | Any other 4xx answer, including an HTML 404 page and a 403 to the login check, or a 2xx answer that isn't the content type that the CLI asked for. These come from whatever answers in front of Metabase, not from Metabase.                                                                               | `1`                                                                                                     |
| `http.server-error`                    | A 5xx answer.                                                                                                                                                                                                                                                                                              | `1`                                                                                                     |
| `network.unreachable`                  | The server couldn't be reached, or the connection dropped before its answer arrived whole.                                                                                                                                                                                                                 | `1`                                                                                                     |
| `network.tls`                          | The TLS connection failed: a certificate that the OS doesn't trust, such as one from a private CA or a proxy, an expired one, or `https://` against a plain-HTTP server.                                                                                                                                   | `1`                                                                                                     |
| `timeout`                              | A request or a wait timed out.                                                                                                                                                                                                                                                                             | `1`, or `2` from a git command that `mb ci run` runs                                                    |
| `environment.missing-tool`             | A program that the command runs, such as git, isn't installed or isn't on `PATH`.                                                                                                                                                                                                                          | `2`                                                                                                     |
| `environment.tool-failed`              | A program that the command runs, such as git, failed.                                                                                                                                                                                                                                                      | `2`                                                                                                     |
| `environment.unwritable`               | A file or folder that the command writes can't be written, such as a log in a read-only checkout.                                                                                                                                                                                                          | `2`                                                                                                     |
| `environment.not-ignored`              | git wouldn't ignore a file that the command writes and that holds data from the server, such as a run log under a `.gitignore` that ignores nothing.                                                                                                                                                       | `2`                                                                                                     |
| `interrupted`                          | The run was interrupted (Ctrl+C) or a prompt was cancelled.                                                                                                                                                                                                                                                | `130`                                                                                                   |
| `input.invalid`                        | A JSON body or document failed validation.                                                                                                                                                                                                                                                                 | `1`                                                                                                     |
| `response.unexpected-shape`            | The server answered with a shape that the CLI doesn't expect, such as no body to stream or a list that ignores `--offset`. Also a server that changed since the profile's last probe, when the fresh probe couldn't be saved to the profile, and an npm registry answer that isn't its dist-tags document. | `1`                                                                                                     |
| `write.partial`                        | The server applied a write only in part.                                                                                                                                                                                                                                                                   | `1`                                                                                                     |
| `result.failed`                        | The operation ran and reported a failure, such as a failing test or run.                                                                                                                                                                                                                                   | `1`                                                                                                     |
| `internal`                             | An unexpected failure: an OS error that the message names, such as a file that the CLI can't read or write, or a CLI bug.                                                                                                                                                                                  | `1`                                                                                                     |

`knownRange` is the range of Metabase majors that the CLI is built against, which [`mb auth status`](../auth.md#mb-auth-status) reports with `--json`.

## See the detail of a failure

Set `MB_VERBOSE=1` to get the detail that the CLI holds about a failure, such as the request it sent and the server's answer:

```sh
MB_VERBOSE=1 mb card get <card-id>
```

Text output prints the detail as JSON on stderr, after the message. Without the variable, an error that has a detail ends with `(rerun with MB_VERBOSE=1 for details)`. JSON output adds the detail to the error as `detail`.

The detail is for finding the cause of a failure. Its fields differ from one error to the next, so don't branch on them.
