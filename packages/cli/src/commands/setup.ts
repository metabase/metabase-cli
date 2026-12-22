import { SetupInput } from "@metabase/client/domain/setup";
import { SetupSummary, setupSummaryView } from "../output/views/setup";
import { renderSaved } from "../output/render";

import { bodyInputFlags } from "./body-flags";
import { connectionFlags, outputFlags, profileFlag } from "./flags";
import { defineMetabaseCommand } from "./runtime";

export default defineMetabaseCommand({
  meta: {
    name: "setup",
    description: "Complete the initial setup wizard with a default user",
  },
  details: [
    "Runs once, on an instance that isn't set up yet, and fails on any other, so it's mostly for bootstrapping local and test instances.",
    "Like every command that reaches a server, `setup` needs a URL and a credential (`--url` and `--api-key`, `$MB_URL` and `$MB_API_KEY`, or a profile), and exits 2 without one, though an instance that isn't set up has no API key yet.",
    "It prints `Metabase setup complete.` in text. In JSON, or with `--full`, it prints the admin's `email` and the `site_name` it set up instead, read from the body, and `--fields` prints only the ones it names, in either format. The server answers with a session for the new admin, which is a credential, so no format prints it, `--full` included.",
  ].join("\n\n"),
  docs: "The body carries the setup token, the default user, and a `prefs` block with `site_name`. The token is the `setup-token` that the server's public session properties carry before setup.",
  requires: ["setup.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
  },
  inputSchema: SetupInput,
  outputSchema: SetupSummary,
  examples: [
    "cat setup.json | mb setup",
    "mb setup --file setup.json",
    'mb setup --body \'{"token":"<setup-token>","user":{"email":"a@b.c","password":"..."},"prefs":{"site_name":"Acme"}}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    await client.setup.create(body);
    const summary = { email: body.user.email, site_name: body.prefs.site_name };
    renderSaved(summary, setupSummaryView, "Metabase setup complete.", ctx);
  },
});
