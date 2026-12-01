import { z } from "zod";

import type { TokenFeatures } from "../domain/session-properties";
import { KNOWN_RANGE } from "./known-range";

// A rule holds on every major from `since` through `until` (both inclusive) on which the server
// also grants `tokenFeature`. Names describe the behaviour a consumer branches on, never the
// version it arrived in, so a rule reads the same after the majors around it leave the window.
// The table is the one place a server behaviour is pinned to a generation, so it also holds rules
// only the e2e suite branches on (`invalidMbqlIsBadRequest`, `collectionItemsTotalOnEmptyPage`,
// `transformTargetTableLinkedOnCreate`, `libraryDashboards`, `builtInTransformJobsStartInactive`); a rule with no reader in
// `resources/` is not an orphan.
export interface FeatureRule {
  readonly since: number;
  readonly until?: number;
  readonly tokenFeature?: string;
}

export const FEATURE_RULES = {
  dataActionCollections: { since: 65 },
  dataActionsWithoutModel: { since: 65 },
  dataApps: { since: 65, tokenFeature: "data-apps" },
  metadataSync: { since: 66 },
  transforms: { since: 59 },
  transformJobActivation: { since: 61 },
  builtInTransformJobsStartInactive: { since: 66 },
  measures: { since: 59 },
  collectionItemMeasures: { since: 61 },
  explorations: { since: 65 },
  tableFromDefinition: { since: 64 },
  library: { since: 59, tokenFeature: "library" },
  libraryDashboards: { since: 65 },
  tablePublishTargetCollection: { since: 62 },
  tablePublishedByCollection: { since: 66 },
  remoteSync: { since: 58, tokenFeature: "remote_sync" },
  remoteSyncRemoteChanges: { since: 59, tokenFeature: "remote_sync" },
  // From v66 the server compares against the remote on every call and keeps no cache.
  remoteSyncChangesCache: { since: 59, until: 65, tokenFeature: "remote_sync" },
  remoteSyncTaskOutcome: { since: 63 },
  // From v66 the server names a changed item's collection in full instead of by id.
  remoteSyncDirtyItemsByCollectionId: { since: 58, until: 65, tokenFeature: "remote_sync" },
  remoteSyncImportNamesDirtyObjects: { since: 64, tokenFeature: "remote_sync" },
  remoteSyncTestConnection: { since: 62, tokenFeature: "remote_sync" },
  remoteSyncTaskHeartbeat: { since: 65 },
  remoteSyncCollectionsOnlyUpdate: { since: 60 },
  remoteSyncExportPreflight: { since: 63, tokenFeature: "remote_sync" },
  remoteSyncBranchGuard: { since: 63 },
  remoteSyncMerge: { since: 63, tokenFeature: "remote_sync" },
  // From v66 the server has no such setting and drops the key unread.
  remoteSyncTransformsSetting: { since: 59, until: 65 },
  contentTranslation: { since: 58, tokenFeature: "content_translation" },
  contentVerification: { since: 58, tokenFeature: "content_verification" },
  transformTargetTableId: { since: 61 },
  transformSourceTablesAsList: { since: 60 },
  transformTargetTableLinkedOnCreate: { since: 61, until: 61 },
  transformJobRunIdIsNumeric: { since: 64 },
  transformCheckpointReset: { since: 60 },
  fieldDataSensitivity: { since: 64 },
  fieldRemappingAppendsDisplayColumns: { since: 58, until: 59 },
  transformDagRuns: { since: 64 },
  unifiedTransformRuns: { since: 64 },
  transformTests: { since: 65, tokenFeature: "transforms-testing" },
  libraryChildrenCarryType: { since: 62 },
  collectionItemsTotalOnEmptyPage: { since: 64 },
  invalidMbqlIsBadRequest: { since: 59 },
  boxplotDisplay: { since: 59 },
  nativeTableTemplateTag: { since: 59 },
  smartLinkMeasureModel: { since: 60 },
  dashboardSubscriptionFilters: { since: 58, tokenFeature: "dashboard_subscription_filters" },
  dependencyGraph: { since: 58, tokenFeature: "dependencies" },
  dependencyItemListings: { since: 59, tokenFeature: "dependencies" },
  dependencyAsyncBackfill: { since: 60, tokenFeature: "dependencies" },
  // Archived upstream entities in `graph`, dropped and hidden tables in `unreferenced` and `breaking`,
  // and archived sources in `breaking`; older servers leave them out.
  dependencyKeepsArchivedSources: { since: 63, tokenFeature: "dependencies" },
  // Query analysis traces an error back to a transform. A 60 server does so from 60.10.1 on, a 61
  // one from 61.5, a 62 one from 62.2, and a 63 one always does.
  dependencyTransformErrorSources: { since: 63, tokenFeature: "dependencies" },
  lintReport: { since: 66, tokenFeature: "dependencies" },
  measureDependencyGraph: { since: 59 },
  actionDependencyGraph: { since: 65 },
  tableListAccessFilters: { since: 59 },
  tableListTransformTargets: { since: 60 },
  tableListPublishedFilter: { since: 63 },
  tableUnusedFilter: { since: 58, tokenFeature: "dependencies" },
  tableDataLayerTiers: { since: 59 },
  bulkTableEdit: { since: 59 },
  tableUserValueWithdrawal: { since: 64 },
  bulkTableSync: { since: 59 },
  erd: { since: 62, tokenFeature: "schema-viewer" },
  documentCopy: { since: 59 },
  transformInspector: { since: 60, tokenFeature: "transforms-python" },
  pythonLibrary: { since: 58, tokenFeature: "transforms-python" },
  pythonTestRun: { since: 58, tokenFeature: "transforms-python" },
  sourceReplacement: { since: 60, tokenFeature: "dependencies" },
  metricDefinitionQuery: { since: 60 },
  metricDimensionListing: { since: 64 },
  oauthFullAccessScopeUnadvertised: { since: 64 },
  exportCsvByteOrderMark: { since: 63 },
  // A timeline or timeline event takes the icons mail_at, info, note and event.
  timelineExtendedIcons: { since: 64 },
  workspaces: { since: 66, tokenFeature: "workspaces" },
  taskRuns: { since: 59 },
  // A 60 server reports both switches from 60.1 on, and a 61 one always does.
  aiFeatureSwitches: { since: 61 },
} satisfies Record<string, FeatureRule>;

export type FeatureName = keyof typeof FEATURE_RULES;

export function isFeatureName(name: string): name is FeatureName {
  return Object.hasOwn(FEATURE_RULES, name);
}

export const FEATURE_NAMES: ReadonlyArray<FeatureName> =
  Object.keys(FEATURE_RULES).filter(isFeatureName);

export const Features = z.record(z.enum(FEATURE_NAMES), z.boolean());
export type Features = z.infer<typeof Features>;

/**
 * Which servers hold `feature`, as a reader says it: the majors its rule spans and the token
 * feature it needs, each left out where every supported server meets it.
 */
export function featureAvailability(feature: FeatureName): string {
  const rule: FeatureRule = FEATURE_RULES[feature];
  const token = rule.tokenFeature === undefined ? null : `token ${rule.tokenFeature}`;
  const parts = [majorSpan(rule), token].filter((part) => part !== null);
  if (parts.length === 0) {
    throw new Error(`${feature} holds on every supported server, so it gates nothing`);
  }
  return parts.join(", ");
}

/**
 * Whether every supported server that holds `feature` also holds `other`: the majors its rule
 * spans lie within the other's, and it needs the other's token feature, if the other needs one.
 */
export function featureImplies(feature: FeatureName, other: FeatureName): boolean {
  const rule: FeatureRule = FEATURE_RULES[feature];
  const otherRule: FeatureRule = FEATURE_RULES[other];
  const startsWithin = supportedSince(rule) >= supportedSince(otherRule);
  const endsWithin =
    otherRule.until === undefined || (rule.until !== undefined && rule.until <= otherRule.until);
  const tokenCovered =
    otherRule.tokenFeature === undefined || otherRule.tokenFeature === rule.tokenFeature;
  return startsWithin && endsWithin && tokenCovered;
}

function supportedSince(rule: FeatureRule): number {
  return Math.max(rule.since, KNOWN_RANGE.min);
}

function majorSpan(rule: FeatureRule): string | null {
  const floor = rule.since > KNOWN_RANGE.min ? `v${rule.since}` : null;
  if (rule.until === undefined) {
    return floor === null ? null : `${floor}+`;
  }
  if (floor === null) {
    return `up to v${rule.until}`;
  }
  return rule.since === rule.until ? `${floor} only` : `${floor}-v${rule.until}`;
}

// The major a rule reads: a release's own, or `"development"` for a build ahead of every release,
// which is past every `since` and every `until`.
export type RuleMajor = number | "development";

export function evaluateFeatures(
  major: RuleMajor,
  tokenFeatures: Readonly<TokenFeatures> | null,
): Features {
  const entries = FEATURE_NAMES.map((name) => [
    name,
    ruleHolds(FEATURE_RULES[name], major, tokenFeatures),
  ]);
  return Features.parse(Object.fromEntries(entries));
}

function ruleHolds(
  rule: FeatureRule,
  major: RuleMajor,
  tokenFeatures: Readonly<TokenFeatures> | null,
): boolean {
  return ruleGap(rule, major, tokenFeatures) === null;
}

// The server is older than the rule's `since`.
export interface VersionGap {
  readonly kind: "version";
}

// The server is newer than `until`, the last major the rule holds on.
export interface EndedGap {
  readonly kind: "ended";
  readonly until: number;
}

export interface TokenGap {
  readonly kind: "token";
  readonly tokenFeature: string;
}

export type FeatureGap = VersionGap | EndedGap | TokenGap;

// The half of the rule the server fails, version first: whether a token grants a route only
// matters on a server that has the route.
export function ruleGap(
  rule: FeatureRule,
  major: RuleMajor,
  tokenFeatures: Readonly<TokenFeatures> | null,
): FeatureGap | null {
  if (major !== "development" && major < rule.since) {
    return { kind: "version" };
  }
  if (rule.until !== undefined && (major === "development" || major > rule.until)) {
    return { kind: "ended", until: rule.until };
  }
  if (rule.tokenFeature === undefined) {
    return null;
  }
  const granted = tokenFeatures !== null && tokenFeatures[rule.tokenFeature] === true;
  return granted ? null : { kind: "token", tokenFeature: rule.tokenFeature };
}
