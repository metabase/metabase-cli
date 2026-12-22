import { z } from "zod";

import { displayUrl } from "@metabase/client/url";

import { readProfileRecord } from "../../core/auth/storage";
import { ServerSummary, summarizeServer } from "../../core/auth/server-summary";
import { readEnvCredentials, resolveProfileName, resolveServerUrl } from "../../core/config";
import { ENV_API_KEY, ENV_URL } from "../../core/env";
import {
  ProbedUser,
  profileAuthMethod,
  ProfileAuthMethod,
  ProfileLastFailure,
} from "../../core/auth/profile-record";
import { renderItem } from "../../output/render";
import type { ResourceView } from "../../output/view";
import { outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  renderAuthMethod,
  renderSkew,
  renderTimestamp,
  renderUserName,
  renderUserRole,
  renderVersionTag,
} from "./render";

// Where the connection comes from: the profile, or MB_URL and MB_API_KEY, which every command
// connects with when both are set.
const AuthSource = z.enum(["profile", "env"]);

export const AuthStatus = z.object({
  profile: z.string(),
  source: AuthSource,
  present: z.boolean(),
  url: z.string().nullable(),
  method: ProfileAuthMethod.nullable(),
  user: ProbedUser.nullable(),
  ...ServerSummary.shape,
  lastProbedAt: z.iso.datetime().nullable(),
  lastFailure: ProfileLastFailure.nullable(),
});
type AuthStatusJson = z.infer<typeof AuthStatus>;

const authStatusView: ResourceView<AuthStatusJson> = {
  compactPick: AuthStatus,
  tableColumns: [
    { key: "profile", label: "Profile" },
    { key: "source", label: "Source" },
    { key: "present", label: "Authenticated" },
    { key: "url", label: "URL" },
    { key: "method", label: "Auth", format: (value) => renderAuthMethod(value) },
    { key: "user", label: "Logged in as", format: (value) => renderUserName(value) },
    { key: "user", label: "Role", format: (value) => renderUserRole(value) },
    { key: "version", label: "Version", format: (value) => renderVersionTag(value) },
    { key: "skew", label: "Skew", format: (value) => renderSkew(value) },
    { key: "lastProbedAt", label: "Last probed", format: (value) => renderTimestamp(value) },
  ],
};

export default defineMetabaseCommand({
  meta: { name: "status", description: "Show authentication status for a profile" },
  details: `With \`${ENV_URL}\` and \`${ENV_API_KEY}\` both set, every command connects with them, whatever the profile, so it reports that connection with \`source\` \`env\`, and no user or server, since nothing is cached for it. A URL with an \`@\` past its host, as when a password holds an unencoded \`/\`, \`?\` or \`#\`, is refused with exit 2, in words that quote none of it; percent-encode the password.`,
  docs: "Reads what the last probe cached, and never contacts the server. Shows the auth method (`OAuth` or `API key`), user, role, server version and skew.",
  requires: null,
  args: { ...outputFlags, ...profileFlag },
  outputSchema: AuthStatus,
  examples: ["mb auth status --json", "mb auth status --profile staging"],
  async run({ args, ctx }) {
    const profileName = resolveProfileName(args.profile);
    const env = readEnvCredentials();

    // The precedence `resolveConfig` gives the environment, so the status names the connection
    // every other command makes.
    if (env.url && env.apiKey) {
      renderItem(
        {
          profile: profileName,
          source: "env",
          present: true,
          url: displayUrl(await resolveServerUrl({ profile: args.profile, url: undefined })),
          method: "apiKey",
          user: null,
          ...summarizeServer(null),
          lastProbedAt: null,
          lastFailure: null,
        },
        authStatusView,
        ctx,
      );
      return;
    }

    const record = await readProfileRecord(profileName);

    if (record === null) {
      renderItem(
        {
          profile: profileName,
          source: "profile",
          present: false,
          url: null,
          method: null,
          user: null,
          ...summarizeServer(null),
          lastProbedAt: null,
          lastFailure: null,
        },
        authStatusView,
        ctx,
      );
      return;
    }

    const probe = record.lastProbe;
    renderItem(
      {
        profile: profileName,
        source: "profile",
        present: true,
        url: displayUrl(record.url),
        method: profileAuthMethod(record),
        user: probe?.user ?? null,
        ...summarizeServer(probe),
        lastProbedAt: probe?.at ?? null,
        lastFailure: record.lastFailure,
      },
      authStatusView,
      ctx,
    );
  },
});
