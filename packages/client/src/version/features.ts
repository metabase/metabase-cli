import { z } from "zod";

import type { TokenFeatures } from "../domain/session-properties";
import { KNOWN_RANGE } from "./known-range";

// A rule holds on every major from `since` through `until` (both inclusive) on which the server
// also grants `tokenFeature`. Names describe the behaviour a consumer branches on, never the
// version it arrived in, so a rule reads the same after the majors around it leave the window.
// The table is the one place a server behaviour is pinned to a generation, so it also holds rules
// only the e2e suite branches on (`invalidMbqlIsBadRequest`, `collectionItemsTotalOnEmptyPage`,
// `transformTargetTableLinkedOnCreate`, `libraryDashboards`, `libraryCreatedSynced`, `builtInTransformJobsStartInactive`); a rule with no reader in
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
  // An enterprise build takes `data-app` as a search model without the data-apps token.
  dataAppSearch: { since: 65 },
  dataAppPdfExport: { since: 66 },
  // Metabase writes an app's `src/metabase.queries.ts` and `src/metabase.actions.ts` from the
  // questions and actions the request names.
  dataAppGeneratedTypeScript: { since: 67, tokenFeature: "data-apps" },
  // Metabase writes an app's `src/metabase.schema.ts`, and the YAML files of its questions and
  // actions from their `defineQuery` and `defineAction` exports.
  dataAppSchemaGeneration: { since: 65, until: 66, tokenFeature: "data-apps" },
  // An MBQL query converts between its instance form, with ids, and the external form serialized
  // files hold.
  queryFormConversion: { since: 67 },
  serialization: { since: 58, tokenFeature: "serialization" },
  // Lint, normalize, and the setting naming the entity files they read from a repository.
  serializationLint: { since: 66, tokenFeature: "serialization" },
  metadataSync: { since: 67 },
  transforms: { since: 59 },
  transformJobActivation: { since: 61 },
  // A run of a job without tags, or asked for from a remote-sync worktree other than the default, is
  // a 403.
  transformJobRunNeedsTags: { since: 66 },
  // A job run skips the dependencies that are already fresh unless it is told to run them all; an
  // older server runs every dependency.
  transformJobRunSkipsFreshDependencies: { since: 63 },
  builtInTransformJobsStartInactive: { since: 66 },
  measures: { since: 59 },
  collectionItemMeasures: { since: 61 },
  explorations: { since: 65 },
  tableFromDefinition: { since: 64 },
  library: { since: 59, tokenFeature: "library" },
  libraryDashboards: { since: 65 },
  // The Library and its sections are created flagged for remote sync, so a read-only instance with
  // a remote configured refuses writes into them.
  libraryCreatedSynced: { since: 66, tokenFeature: "library" },
  tablePublishTargetCollection: { since: 62 },
  tablePublishedByCollection: { since: 66 },
  remoteSync: { since: 58, tokenFeature: "remote_sync" },
  // A request may name the worktree it works in, the main app or one an admin created for a branch;
  // a server without worktrees ignores the name and works in the main app.
  remoteSyncWorktrees: { since: 66, tokenFeature: "remote_sync" },
  remoteSyncRemoteChanges: { since: 59, tokenFeature: "remote_sync" },
  // From v66 the server compares against the remote on every call and keeps no cache.
  remoteSyncChangesCache: { since: 59, until: 65, tokenFeature: "remote_sync" },
  remoteSyncTaskOutcome: { since: 63 },
  // From v66 the server names a changed item's collection in full instead of by id.
  remoteSyncDirtyItemsByCollectionId: { since: 58, until: 65, tokenFeature: "remote_sync" },
  // A change is recorded on the object when it is written, so only objects then in sync scope count.
  remoteSyncDirtyTrackedPerObject: { since: 58, until: 65, tokenFeature: "remote_sync" },
  // A synced entity is dirty while its export differs, byte for byte, from its file at the last sync.
  remoteSyncDirtyFromExport: { since: 66, tokenFeature: "remote_sync" },
  // From v66 a dirty import's refusal carries only `conflicts`; `gitSync.dirty` names the changes.
  remoteSyncImportNamesDirtyObjects: { since: 64, until: 65, tokenFeature: "remote_sync" },
  remoteSyncTestConnection: { since: 62, tokenFeature: "remote_sync" },
  remoteSyncTaskHeartbeat: { since: 65 },
  remoteSyncCollectionsOnlyUpdate: { since: 60 },
  remoteSyncExportPreflight: { since: 63, tokenFeature: "remote_sync" },
  remoteSyncBranchGuard: { since: 63 },
  // An import that does not assert the tracked branch is a 400; later servers check the assertion
  // only when one is given.
  remoteSyncImportRequiresBranchAssertion: { since: 63, until: 63 },
  remoteSyncMerge: { since: 63, tokenFeature: "remote_sync" },
  // A merge with no merge base, after a rewritten remote history or on an instance that has never
  // synced, ends in conflict, and the export preflight of a never-synced instance reports nothing.
  remoteSyncMergeNeedsBase: { since: 63, until: 65, tokenFeature: "remote_sync" },
  // With no merge base, a merge and the export preflight compare against an empty one: an entity on
  // one side only is kept, and one that differs between the sides conflicts.
  remoteSyncMergeFromEmptyBase: { since: 66, tokenFeature: "remote_sync" },
  // From v66 `create-branch` branches from the tip of the branch the main app tracks and leaves the
  // setting alone.
  remoteSyncCreateBranchSwitchesBranch: { since: 58, until: 65, tokenFeature: "remote_sync" },
  // Before v66 `stash` starts the new branch at the tracked branch's tip.
  remoteSyncStashFromLastSync: { since: 66, tokenFeature: "remote_sync" },
  // From v66 the server has no such setting and drops the key unread.
  remoteSyncTransformsSetting: { since: 59, until: 65 },
  // Every transform syncs, with no setting to turn it off; v58 syncs none.
  remoteSyncEveryTransform: { since: 66, tokenFeature: "remote_sync" },
  // Any collection takes the sync flag, cascading to its subtree; the Library syncs once flagged.
  remoteSyncFlagsAnyCollection: { since: 58, until: 65, tokenFeature: "remote_sync" },
  // An export carries only the flagged top-level collections, each with its subtree.
  remoteSyncExportsTopLevelCollectionsOnly: { since: 58, until: 58, tokenFeature: "remote_sync" },
  // Only a top-level collection that is not personal takes the flag; the Library always syncs.
  remoteSyncFlagsTopLevelOnly: { since: 66, tokenFeature: "remote_sync" },
  // A write that leaves synced content using unsynced content is refused with 400.
  remoteSyncDependenciesCheckedOnWrite: { since: 58, until: 65, tokenFeature: "remote_sync" },
  // Writes are not checked; an export or a merging import fails naming each unsynced dependency.
  remoteSyncDependenciesCheckedOnSync: { since: 66, tokenFeature: "remote_sync" },
  // A read-only instance imports the tracked branch with force, over changes not yet exported;
  // before v66 the remote-sync settings refuse the switch to read-only while the instance is dirty.
  remoteSyncReadOnlyForcesImport: { since: 66, tokenFeature: "remote_sync" },
  // The git-sync settings are named `git-sync-*`; a server without it names them `remote-sync-*`,
  // and a 66 patch release may carry either name.
  gitSyncSettingNames: { since: 67 },
  contentTranslation: { since: 58, tokenFeature: "content_translation" },
  contentVerification: { since: 58, tokenFeature: "content_verification" },
  // Without the token, `application-colors`, `application-font` and `application-font-files` read
  // as unset: the instance shows Metabase's colors and font.
  whitelabelLook: { since: 58, tokenFeature: "whitelabel" },
  transformTargetTableId: { since: 61 },
  transformSourceTablesAsList: { since: 60 },
  transformTargetTableLinkedOnCreate: { since: 61, until: 61 },
  transformJobRunIdIsNumeric: { since: 64 },
  fieldDataSensitivity: { since: 64 },
  // From v64 (the latest patches of 64 and 65) `null` for a field's display name, visibility or
  // values setting is a 400; earlier servers withdraw the value.
  fieldUserValueWithdrawal: { since: 58, until: 63 },
  // From v64 (the latest patches of 64 and 65) only sync sets a field's `nfc_path`, and an update
  // drops it unread.
  fieldNfcPathWrite: { since: 58, until: 63 },
  fieldRemappingAppendsDisplayColumns: { since: 58, until: 59 },
  transformDagRuns: { since: 64 },
  transformIndexes: { since: 64 },
  unifiedTransformRuns: { since: 64 },
  transformTests: { since: 65, tokenFeature: "transforms-testing" },
  cardTests: { since: 66, tokenFeature: "transforms-testing" },
  segmentTests: { since: 66, tokenFeature: "transforms-testing" },
  measureTests: { since: 66, tokenFeature: "transforms-testing" },
  actionTests: { since: 66, tokenFeature: "transforms-testing" },
  dataTestFixedClock: { since: 66, tokenFeature: "transforms-testing" },
  dataTestRuns: { since: 66, tokenFeature: "transforms-testing" },
  // Saved test fixtures, which a data test's input names as `format: "fixture"`; a server without
  // them refuses that format with a 400.
  dataTestFixtures: { since: 66, tokenFeature: "transforms-testing" },
  testSuites: { since: 66, tokenFeature: "transforms-testing" },
  // An action test needs a writable connection that differs from the default one on its database
  // and, where the driver lists table privileges, a default login that may change no table; 66.1 to
  // 66.3.1 ask the same of every type of data test. A test read in full carries `database_refusal`,
  // and a transform or action test `can_run`. 66.1 is the first release with all of this; the 66.0
  // betas, which this major-only rule also covers, refuse at most an action test on a database with
  // no writable connection.
  dataTestsNeedWritableConnection: { since: 66, tokenFeature: "transforms-testing" },
  // A test whose transform does not run is refused with `transform-failed`; later servers say
  // `query-failed`.
  transformTestTransformFailedCode: { since: 65, until: 65, tokenFeature: "transforms-testing" },
  // An `equals` expectation in `format: "sql"` is saved and reports `error` on every run.
  transformTestEqualsRowsOnly: { since: 58, until: 65 },
  // An `equals` expectation may give its rows as a query, `format: "sql"`.
  transformTestEqualsSql: { since: 66 },
  libraryChildrenCarryType: { since: 62 },
  collectionItemsTotalOnEmptyPage: { since: 64 },
  // From v66 a collection update without `archived` keeps the stored state instead of restoring it.
  collectionUpdateAbsentArchivedRestores: { since: 58, until: 65 },
  invalidMbqlIsBadRequest: { since: 59 },
  boxplotDisplay: { since: 59 },
  nativeTableTemplateTag: { since: 59 },
  // A server holding it reads back a field filter's column as `field-id`, never as `dimension`.
  templateTagFieldId: { since: 66 },
  queryMetadataSourceCards: { since: 66 },
  smartLinkMeasureModel: { since: 60 },
  dashboardSubscriptionFilters: { since: 58, tokenFeature: "dashboard_subscription_filters" },
  notificationSendOutcome: { since: 66 },
  dependencyGraph: { since: 58, tokenFeature: "dependencies" },
  dependencyItemListings: { since: 59, tokenFeature: "dependencies" },
  dependencyAsyncBackfill: { since: 60, tokenFeature: "dependencies" },
  // Archived upstream entities in `graph`, dropped and hidden tables in `unreferenced` and `breaking`,
  // and archived sources in `breaking`; older servers leave them out.
  dependencyKeepsArchivedSources: { since: 63, tokenFeature: "dependencies" },
  // Query analysis traces an error back to a transform. A 60 server does so from 60.10.1 on, a 61
  // one from 61.5, a 62 one from 62.2, and a 63 one always does.
  dependencyTransformErrorSources: { since: 63, tokenFeature: "dependencies" },
  // Query analysis traces an error back to a segment, measure or action, and `breaking` lists every
  // kind that can be a source unless `types` narrows it; a 66 patch release may carry it too.
  dependencySegmentMeasureActionErrorSources: { since: 67, tokenFeature: "dependencies" },
  lintReport: { since: 66, tokenFeature: "dependencies" },
  measureDependencyGraph: { since: 59 },
  actionDependencyGraph: { since: 65 },
  dataAppDependencyGraph: { since: 65, tokenFeature: "dependencies" },
  // Saved data tests and test fixtures are graph nodes, and `dependents_count` counts them. 66.1.2
  // is the first release with them; this major-only rule also covers 66.0 to 66.1.1, which lack them.
  dataTestDependencyGraph: { since: 66 },
  // From v66 no database stands in for the saved questions.
  savedQuestionsDatabase: { since: 58, until: 65 },
  // A database can be made a stub, which keeps its tables and the content on them and loses its
  // connection details.
  databaseStubbing: { since: 67 },
  tableListAccessFilters: { since: 59 },
  tableListTransformTargets: { since: 60 },
  tableListPublishedFilter: { since: 63 },
  tableUnusedFilter: { since: 58, tokenFeature: "dependencies" },
  tableDataLayerTiers: { since: 59 },
  // From v66 `data_layer` alone says whether a table is hidden.
  tableVisibilityType: { since: 58, until: 65 },
  // From v66 every table sits in a layer, so `data_layer: null` is a 400.
  tableDataLayerWithdrawal: { since: 58, until: 65 },
  bulkTableEdit: { since: 59 },
  // The scheduled analysis leaves an edited `entity_type` alone; an older server sets it again to
  // the type it derives from the table name.
  tableEntityTypeEditSurvivesAnalysis: { since: 64 },
  // Deleting an id that names no group is a 404; an older server reports it deleted.
  groupDeleteChecksId: { since: 66 },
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
  // An older server has no MCP server at `/api/metabase-mcp`.
  mcpServer: { since: 60 },
  // The MCP server takes only OAuth tokens; an older one also takes an API key.
  mcpServerOAuthOnly: { since: 65 },
  exportCsvByteOrderMark: { since: 63 },
  // A timeline or timeline event takes the icons mail_at, info, note and event.
  timelineExtendedIcons: { since: 64 },
  // A dashboard card draws the timelines its card's `visualization_settings` list; an older server
  // draws no events on a dashboard.
  timelineEventsOnDashboardCards: { since: 64 },
  // A saved question draws the timelines its `visualization_settings` list; an older server draws
  // those in the question's collection.
  timelineSelectionOnSavedQuestions: { since: 65 },
  // A CSV upload over 50 MB is a 413; an older server sets no limit of its own.
  uploadSizeLimit: { since: 64 },
  workspaces: { since: 66, tokenFeature: "workspaces" },
  // A workspace takes one more database, or gives one up, after its create.
  workspaceDatabaseChanges: { since: 67 },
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
