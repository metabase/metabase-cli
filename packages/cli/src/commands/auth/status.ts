import { z } from "zod";

import { displayUrl } from "@metabase/client/url";

import { readProfileRecord } from "../../core/auth/storage";
import { ServerSummary, summarizeServer } from "../../core/auth/server-summary";
import { resolveProfileName } from "../../core/config";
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
  renderUserEmail,
  renderUserName,
  renderUserRole,
  renderVersionTag,
} from "./render";

export const AuthStatus = z.object({
  profile: z.string(),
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
    { key: "present", label: "Authenticated" },
    { key: "url", label: "URL" },
    { key: "method", label: "Auth", format: (value) => renderAuthMethod(value) },
    { key: "user", label: "Logged in as", format: (value) => renderUserName(value) },
    { key: "user", label: "Email", format: (value) => renderUserEmail(value) },
    { key: "user", label: "Role", format: (value) => renderUserRole(value) },
    { key: "version", label: "Version", format: (value) => renderVersionTag(value) },
    { key: "skew", label: "Skew", format: (value) => renderSkew(value) },
    { key: "lastProbedAt", label: "Last probed", format: (value) => renderTimestamp(value) },
  ],
};

export default defineMetabaseCommand({
  meta: { name: "status", description: "Show authentication status for a profile" },
  docs: "Reads what the last probe cached, and never contacts the server. Shows the auth method (`OAuth` or `API key`), user, their email, role, server version and skew. `user.email` is `null` for a profile last probed by an older CLI, until the next `mb auth login` or `mb auth list`.",
  requires: null,
  args: { ...outputFlags, ...profileFlag },
  outputSchema: AuthStatus,
  examples: ["mb auth status --json", "mb auth status --profile staging"],
  async run({ args, ctx }) {
    const profileName = resolveProfileName(args.profile);
    const record = await readProfileRecord(profileName);

    if (record === null) {
      renderItem(
        {
          profile: profileName,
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
