import { z } from "zod";

import { AbortError } from "@metabase/client/errors";

import packageJson from "../../package.json" with { type: "json" };
import { fetchNpmDistTags } from "../core/npm-registry";
import {
  buildInstallCommand,
  detectInstallMethod,
  InstallMethodKindSchema,
  PackageManagerSchema,
  type InstallCommand,
  type InstallMethod,
} from "../core/install-method";
import { compareSemver, SemverString } from "../core/semver";
import { renderItem, writeText } from "../output/render";
import { promptConfirm } from "../output/prompt";
import type { RenderOptions } from "../output/types";
import type { ResourceView } from "../output/view";
import { CodedConfigError } from "../runtime/coded-config-error";
import { ProcessNotFoundError, streamProcess } from "../runtime/process";
import { outputFlags } from "./flags";
import { distTagsOptions, registryFlag } from "./registry-flag";
import { defineMetabaseCommand } from "./runtime";

const UpgradeCommandSchema = z.object({
  argv: z.array(z.string()).min(1),
  display: z.string(),
});

export const UpgradeStatus = z.object({
  packageName: z.string(),
  currentVersion: SemverString,
  latestVersion: SemverString,
  targetVersion: SemverString,
  updateAvailable: z.boolean(),
  changeRequired: z.boolean(),
  installMethod: InstallMethodKindSchema,
  packageManager: PackageManagerSchema,
  binaryPath: z.string(),
  command: UpgradeCommandSchema.nullable(),
  canAutoInstall: z.boolean(),
});
export type UpgradeStatus = z.infer<typeof UpgradeStatus>;

const upgradeStatusView: ResourceView<UpgradeStatus> = {
  compactPick: UpgradeStatus,
  tableColumns: [
    { key: "currentVersion", label: "Current" },
    { key: "latestVersion", label: "Latest" },
    { key: "targetVersion", label: "Target" },
    { key: "updateAvailable", label: "Update available" },
    { key: "installMethod", label: "Install method" },
    { key: "command", label: "Upgrade command", format: formatCommandCell },
  ],
};

export default defineMetabaseCommand({
  meta: {
    name: "upgrade",
    description: "Upgrade the CLI itself to the latest published release",
  },
  details:
    "Finds how the CLI was installed and the latest version on npm. Only an `npm-global` install (npm, pnpm, yarn or bun) is upgraded in place, after a confirmation; for an `npm-local`, `npx`, `dev` or `unknown` install, it prints what to do. Without `--yes`, a run with no TTY installs nothing. `--registry` changes only where the latest version is read: the install uses your package manager's own registry. Exits 0 when it upgrades, finds nothing to do, or prints what to do; 1 on a registry failure; 2 when `--to` isn't a valid semver version, `--registry` isn't a valid `http://` or `https://` URL, or the install fails, its package manager missing or exiting non-zero; and 130 when you cancel.",
  requires: null,
  args: {
    ...outputFlags,
    check: {
      type: "boolean",
      description: "Print update status without installing",
    },
    yes: {
      type: "boolean",
      description: "Skip the confirmation prompt",
      alias: "y",
    },
    to: {
      type: "string",
      description: "Target version (default: latest published); an older one downgrades",
    },
    ...registryFlag,
  },
  outputSchema: UpgradeStatus,
  examples: [
    "mb upgrade",
    "mb upgrade --check",
    "mb upgrade --check --json",
    "mb upgrade --yes",
    "mb upgrade --to 0.1.2",
  ],
  async run({ args, ctx }) {
    const packageName = packageJson.name;
    const currentVersion = SemverString.parse(packageJson.version);
    const install = detectInstallMethod(process.argv[1]);
    const distTags = await fetchNpmDistTags(packageName, distTagsOptions(args.registry));
    const latestVersion = distTags.latest;
    const targetVersion = resolveTargetVersion(args.to, latestVersion);
    const updateAvailable = compareSemver(currentVersion, latestVersion) < 0;
    const changeRequired = compareSemver(currentVersion, targetVersion) !== 0;
    const command = buildInstallCommand(install, packageName, targetVersion);
    const canAutoInstall = install.kind === "npm-global" && command !== null;
    const status: UpgradeStatus = {
      packageName,
      currentVersion,
      latestVersion,
      targetVersion,
      updateAvailable,
      changeRequired,
      installMethod: install.kind,
      packageManager: install.packageManager,
      binaryPath: install.realPath,
      command: command === null ? null : { argv: [...command.argv], display: command.display },
      canAutoInstall,
    };
    emitStatus(status, install, command, ctx);
    if (args.check || !changeRequired || command === null || !canAutoInstall) {
      return;
    }
    const needsPrompt = !args.yes;
    if (needsPrompt && !process.stdin.isTTY) {
      return;
    }
    if (needsPrompt) {
      const confirmed = await promptConfirm({
        message: `Run "${command.display}" now?`,
        initialValue: true,
      });
      if (!confirmed) {
        throw new AbortError();
      }
    }
    const [bin, ...rest] = command.argv;
    const exitCode = await streamProcess(bin, rest, {
      shell: process.platform === "win32",
    }).catch((error: unknown) => {
      if (error instanceof ProcessNotFoundError) {
        throw new CodedConfigError(
          "environment.missing-tool",
          `${bin} is not installed or not on PATH`,
        );
      }
      throw error;
    });
    if (exitCode !== 0) {
      throw new CodedConfigError(
        "environment.tool-failed",
        `upgrade command exited with code ${exitCode ?? "unknown"}`,
      );
    }
  },
});

function resolveTargetVersion(toArg: string | undefined, latestVersion: string): string {
  const trimmed = toArg?.trim();
  if (trimmed === undefined || trimmed === "") {
    return latestVersion;
  }
  return SemverString.parse(trimmed);
}

function emitStatus(
  status: UpgradeStatus,
  install: InstallMethod,
  command: InstallCommand | null,
  ctx: RenderOptions,
): void {
  if (ctx.format === "json" || ctx.fields !== undefined || ctx.full) {
    renderItem(status, upgradeStatusView, ctx);
    return;
  }
  writeText(buildHumanText(status, install, command));
}

function buildHumanText(
  status: UpgradeStatus,
  install: InstallMethod,
  command: InstallCommand | null,
): string {
  if (!status.changeRequired) {
    return `Up to date (${status.currentVersion}).`;
  }
  const headline =
    status.targetVersion === status.latestVersion
      ? `Update available: ${status.currentVersion} → ${status.latestVersion}`
      : `Target ${status.targetVersion} (current ${status.currentVersion}, latest ${status.latestVersion}).`;
  return [headline, ...buildHumanTail(install, command)].join("\n");
}

function buildHumanTail(install: InstallMethod, command: InstallCommand | null): string[] {
  switch (install.kind) {
    case "npm-global": {
      return command === null ? [] : [`Run: ${command.display}`];
    }
    case "npm-local": {
      return command === null ? [] : [`Run in that project: ${command.display}`];
    }
    case "npx": {
      return ["Running via npx — it fetches the latest version on each run, no upgrade needed."];
    }
    case "dev": {
      return [`Running from source at ${install.realPath}. Pull the latest changes and rebuild.`];
    }
    case "unknown": {
      return ["Reinstall with your package manager, e.g. npm install -g @metabase/cli@latest"];
    }
  }
}

function formatCommandCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "object" && "display" in value && typeof value.display === "string") {
    return value.display;
  }
  return "";
}
