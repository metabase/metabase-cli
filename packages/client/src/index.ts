export { createClient } from "./client";
export type { MetabaseClient } from "./client";
export { createTransport } from "./http/transport";
export type {
  Transport,
  ClientCredentials,
  ClientOptions,
  DerivedClientOptions,
  DerivedTransportOptions,
  ErrorObserver,
  ExpectedContentType,
  GuardedRequest,
  HttpMethod,
  PreflightRefused,
  PreflightUnverified,
  QueryValue,
  RequestGuard,
  RequestOptions,
  ServerTagResolver,
  SkippedPreflight,
  TransportOptions,
  TransportRequestOptions,
  WorktreeChoice,
} from "./http/transport";
export type { ListResult } from "./list";

export { openDownload } from "./http/download";
export type { DownloadOptions } from "./http/download";
export { HttpError, isHttpNotFound, SyncRefusedError } from "./http/errors";
export type {
  FieldErrors,
  HttpErrorDetail,
  HttpErrorKind,
  RemoteSyncedDependent,
} from "./http/errors";
export {
  AbortError,
  ChainedRequestError,
  ConfigError,
  errorMessage,
  FailedResultError,
  hasErrorCode,
  InternalError,
  isFileNotFoundError,
  MetabaseError,
  NetworkError,
  PartialWriteError,
  PermissionError,
  ResponseShapeError,
  TimeoutError,
  toMetabaseError,
  UnknownError,
  ValidationError,
} from "./errors";
export type {
  DecodedResponseShapeDetail,
  ErrorCategory,
  HttpTimeoutDetail,
  NetworkErrorDetail,
  NetworkErrorKind,
  PartialWriteAnswer,
  PartialWriteDetail,
  PartialWriteReported,
  PollingTimeoutDetail,
  ResponseShapeErrorDetail,
  TimeoutErrorDetail,
  UnknownErrorDetail,
  UnparseableResponseShapeDetail,
  ValidationErrorDetail,
  ZodResponseShapeDetail,
} from "./errors";

export { oauthLogin } from "./auth/oauth-login";
export type { OAuthLoginDeps, OAuthLoginInput } from "./auth/oauth-login";
export { refreshOAuthCredential, revokeOAuthCredential } from "./auth/oauth-session";
export type {
  AnonymousCredential,
  ApiKeyCredential,
  Credential,
  CredentialRefresher,
  OAuthCredential,
  SessionCredential,
  TransportCredential,
} from "./auth/credential";

export { probeServer } from "./version/probe";
export type { ServerInfo } from "./version/probe";
export {
  DevelopmentBuild,
  describeVersion,
  Edition,
  editionFromTag,
  parseTag,
  ReleaseVersion,
  ServerVersion,
  StoredServerVersion,
} from "./version/tag";
export {
  evaluateFeatures,
  FEATURE_NAMES,
  FEATURE_RULES,
  Features,
  isFeatureName,
  ruleGap,
} from "./version/features";
export type {
  EndedGap,
  FeatureGap,
  FeatureName,
  FeatureRule,
  RuleMajor,
  TokenGap,
  VersionGap,
} from "./version/features";
export { KNOWN_RANGE } from "./version/known-range";
export { createServerProfile, featureGap, ServerProfile, Skew } from "./version/profile";
export {
  isMethodKey,
  METHOD_KEYS,
  METHOD_REQUIREMENTS,
  methodRequirements,
} from "./version/requirements";
export type { MethodKey } from "./version/requirements";
export { checkFeatures, featureFailures } from "./version/requirement-check";
export { CapabilityError, RequirementFailure, RequirementReason } from "./version/capability-error";

export type { Page, PaginateOptions } from "./paginate";
export { pollUntil } from "./poll";
export type { Backoff, PollOptions, PollProgress } from "./poll";
export { parseJson } from "./json";
export type { ParseJsonOptions } from "./json";
export { assertEndpointOrigin, displayUrl, normalizeUrl, redactUrl } from "./url";

export {
  ApiKey,
  ApiKeyCompact,
  ApiKeyCreateInput,
  CreatedApiKey,
  CreatedApiKeyCompact,
} from "./domain/api-key";
export {
  Card,
  CardCompact,
  CardCreateInput,
  CardDetail,
  CardListFilter,
  CardQueryResult,
  CardQueryResultCompact,
  CardType,
  CardUpdateInput,
  ResultColumn,
} from "./domain/card";
export {
  COLLECTION_ITEM_FILTER_MODELS,
  COLLECTION_ITEM_MODELS,
  COLLECTION_PINNED_STATES,
  Collection,
  CollectionAncestor,
  CollectionAuthorityLevel,
  CollectionCompact,
  CollectionCreateInput,
  CollectionDetail,
  CollectionId,
  CollectionItem,
  CollectionItemCompact,
  CollectionItemFilterModel,
  CollectionItemModel,
  CollectionListFilter,
  CollectionNamespace,
  CollectionPinnedState,
  CollectionTreeNode,
  CollectionUpdateInput,
} from "./domain/collection";
export { ContentTranslationUploadResult } from "./domain/content-translation";
export { CronUiDisplayType } from "./domain/cron";
export {
  Dashboard,
  DashboardCompact,
  DashboardCopy,
  DashboardCopyCompact,
  DashboardCopyInput,
  DashboardCreateInput,
  DashboardDetail,
  DashboardLayoutInput,
  DashboardListFilter,
  DashboardParameterConstraints,
  DashboardTab,
  DashboardTabCompact,
  DashboardUncopiedCard,
  DashboardUpdateInput,
  Dashcard,
  DashcardCompact,
  DashcardDetail,
  DashcardPatchInput,
  DashcardVirtualCard,
  DashcardVisualizationSettings,
  UnreadableCard,
} from "./domain/dashboard";
export {
  DataAction,
  DataActionCompact,
  DataActionCreateInput,
  DataActionExecuteInput,
  DataActionExecuteResult,
  DataActionParameter,
  dataActionSchema,
  DataActionUpdateInput,
  ImplicitActionKind,
} from "./domain/data-action";
export {
  DataApp,
  DataAppActionDefinition,
  DataAppActionExport,
  DataAppHttpActionDefinition,
  DataAppCompact,
  DataAppEntry,
  DataAppGenerateActionsInput,
  DataAppGenerateQueriesInput,
  type DataAppGeneratedActions,
  DataAppGeneratedActionsFile,
  type DataAppGeneratedFile,
  DataAppGeneratedFiles,
  type DataAppGeneratedQueries,
  DataAppGeneratedQueriesFile,
  DataAppQueryDefinition,
  DataAppQueryExport,
  DataAppSlug,
  DataAppSummary,
  DataAppUpdateInput,
} from "./domain/data-app";
export {
  Database,
  DatabaseCompact,
  DatabaseCreateInput,
  DatabaseGetInclude,
  DatabaseListInclude,
  DatabaseSyncResult,
  DatabaseUpdateInput,
  DatabaseVirtualTable,
  DatabaseVirtualTableCompact,
} from "./domain/database";
export {
  CompiledQuery,
  CompiledQueryCompact,
  QueryMetadata,
  QueryMetadataCompact,
  QueryMetadataTable,
  VirtualField,
  VirtualFieldCompact,
  VirtualTable,
  VirtualTableCompact,
} from "./domain/dataset";
export {
  BreakingSource,
  BreakingSourceCompact,
  DependencyEdge,
  DependencyEntity,
  DependencyEntityCompact,
  DependencyEntityData,
  DependencyErrorSourceType,
  DependencyFindingError,
  DependencyFindingErrorType,
  DependencyGraph,
  DependencyGraphCompact,
  DependencyItemsSortColumn,
  DependencyNode,
  DependencyNodeCompact,
  DependencyType,
  DependencyUsageType,
  DependentsSortColumn,
} from "./domain/dependency";
export {
  Document,
  DocumentCompact,
  DocumentCopyInput,
  DocumentCreateInput,
  DocumentUpdateInput,
  TipTapNode,
  TipTapNodeInput,
} from "./domain/document";
export {
  EID_MODELS,
  EidModel,
  EidTranslateEntry,
  EidTranslateInput,
  EidTranslateResult,
  EidTranslateResultCompact,
} from "./domain/eid-translation";
export { EmbeddingParams } from "./domain/embedding";
export { Erd, ErdEdge, ErdField, ErdNode } from "./domain/erd";
export {
  Field,
  FieldBaseType,
  FieldCoercionStrategy,
  FieldCompact,
  FieldDataSensitivity,
  FieldDetail,
  FieldRemappedValue,
  FieldSearchMatches,
  FieldSemanticType,
  FieldSummary,
  FieldUpdateInput,
  FieldValues,
  FieldValuesCompact,
  FieldWithDataSensitivity,
  FieldWithDataSensitivityCompact,
  FieldWithTarget,
  hasDataSensitivity,
} from "./domain/field";
export {
  RemoteSyncState,
  SyncBranchCreated,
  SyncDirtyItem,
  SyncDirtyItemCompact,
  SyncExportPreflight,
  SyncExportPreflightCompact,
  SyncExportResult,
  SyncForcePushCasualties,
  SyncImportResult,
  SyncMergeSummary,
  SyncRemoteChanges,
  SyncSettingsUpdateResult,
  SyncStashResult,
  SyncTask,
  SyncTaskCompact,
  SyncTaskStatus,
  SyncTaskType,
  SyncType,
  isSyncTaskFailed,
  isSyncTaskTerminal,
} from "./domain/git-sync";
export {
  Glossary,
  GlossaryCompact,
  GlossaryCreateInput,
  GlossaryUpdateInput,
} from "./domain/glossary";
export { Health, HealthCompact } from "./domain/health";
export {
  HttpActionDraft,
  HttpActionFailureCondition,
  HttpActionParameterValues,
  HttpActionTestError,
  HttpActionTestInput,
  HttpActionTestRequest,
  HttpActionTestResponse,
  HttpActionTestRun,
} from "./domain/http-action";
export {
  HttpService,
  HttpServiceCompact,
  HttpServiceOrigin,
  HttpServiceSecret,
  HttpServiceSecretCreateInput,
  HttpServiceSecretEntry,
  HttpServiceSecretUpdateInput,
  HttpServiceUnsetName,
  HttpServiceValueName,
  HttpServiceVariable,
  HttpServiceVariableCreateInput,
  HttpServiceVariableEntry,
  HttpServiceVariableUpdateInput,
  isStoredHttpServiceEntry,
} from "./domain/http-service";
export { Library, LibraryChild, LibraryCompact, LibraryPublishTablesInput } from "./domain/library";
export { Measure, MeasureCompact, MeasureCreateInput, MeasureUpdateInput } from "./domain/measure";
export {
  MetadataSyncAnswer,
  MetadataSyncApplied,
  MetadataSyncApplyInput,
  MetadataSyncCounts,
  MetadataSyncRequest,
  MetadataSyncRequestInput,
} from "./domain/metadata-sync";
export {
  MetricAddableDimension,
  MetricAddableGroup,
  MetricBinning,
  MetricBreakoutColumn,
  MetricBreakoutValues,
  MetricDefinition,
  MetricDimension,
  MetricDimensionCompact,
  MetricDimensionGroup,
  MetricDimensionListing,
  MetricDimensionRef,
  MetricDimensionRefOptions,
  MetricDimensionSource,
  MetricDimensionStatus,
  MetricFilterClause,
  MetricInstanceFilter,
  MetricLeafRef,
  MetricLeafType,
  MetricMappingTarget,
  MetricMathExpression,
  MetricMathOperator,
  MetricProjection,
} from "./domain/metric";
export type { MetricFilterArgument } from "./domain/metric";
export {
  ModeratedItemType,
  ModerationReview,
  ModerationReviewCompact,
  ModerationReviewCreateInput,
  ModerationStatus,
} from "./domain/moderation-review";
export {
  CARD_PAYLOAD_TYPE,
  Notification,
  NotificationCardPayload,
  NotificationCardPayloadCompact,
  NotificationCardPayloadPatch,
  NotificationChannelType,
  NotificationCompact,
  NotificationCreateInput,
  NotificationHandler,
  NotificationHandlerCompact,
  NotificationPayloadType,
  NotificationRecipient,
  NotificationRecipientCompact,
  NotificationRecipientDetails,
  NotificationRecipientType,
  NotificationSendCondition,
  NotificationSubscription,
  NotificationSubscriptionCompact,
  NotificationSubscriptionType,
  NotificationUpdateInput,
} from "./domain/notification";
export {
  Parameter,
  ParameterMapping,
  ParameterTarget,
  ParameterType,
  ParameterValues,
  ParameterValuesCompact,
  TemporalUnit,
  ValuesQueryType,
  ValuesSourceConfig,
  ValuesSourceType,
} from "./domain/parameter";
export {
  CreateQueriesPermission,
  DataModelPermission,
  DatabasePermissions,
  DownloadPermission,
  PermissionGroup,
  PermissionGroupCompact,
  PermissionGroupCreateInput,
  PermissionGroupUpdateInput,
  PermissionsGraph,
  SavedPermissionGroup,
  SavedPermissionGroupCompact,
  ViewDataPermission,
  YesNoPermission,
} from "./domain/permission";
export {
  Pulse,
  PulseCard,
  PulseCardCompact,
  PulseChannel,
  PulseChannelCompact,
  PulseChannelDetails,
  PulseChannelType,
  PulseCompact,
  PulseCreateInput,
  PulseRecipient,
  PulseRecipientCompact,
  PulseScheduleDay,
  PulseScheduleFrame,
  PulseScheduleType,
  PulseUpdateInput,
} from "./domain/pulse";
export {
  DatasetQuery,
  ExportFormat,
  ExternalQuery,
  PivotExportFormat,
  SortDirection,
  VisualizationSettings,
} from "./domain/query";
export {
  ReplacementCheck,
  ReplacementColumn,
  ReplacementColumnError,
  ReplacementColumnMapping,
  ReplacementEntityType,
  ReplacementError,
  ReplacementModelWithTransformInput,
  ReplacementRun,
  ReplacementRunCompact,
  ReplacementRunStarted,
  ReplacementRunStatus,
  ReplacementSourceInput,
  ReplacementSourceType,
} from "./domain/replacement";
export { SEARCH_MODELS, SearchModel, SearchResult, SearchResultCompact } from "./domain/search";
export { Segment, SegmentCompact, SegmentCreateInput, SegmentUpdateInput } from "./domain/segment";
export { Session, SessionCompact, SessionCreateInput } from "./domain/session";
export { SessionProperties, SessionSettings, TokenFeatures } from "./domain/session-properties";
export {
  Revision,
  RevisionCompact,
  RevisionEntity,
  RevisionRevert,
  RevisionRevertInput,
  RevisionRow,
} from "./domain/revision";
export { Setting, SettingCompact, SettingValue } from "./domain/setting";
export { SetupInput, SetupResult, SetupResultCompact } from "./domain/setup";
export { Snippet, SnippetCompact, SnippetCreateInput, SnippetUpdateInput } from "./domain/snippet";
export {
  Table,
  TableBulkEditFields,
  TableBulkEditInput,
  TableBulkEditResult,
  TableCompact,
  TableDatabase,
  TableDataLayer,
  TableDataLayerMedallion,
  TableDataLayerTier,
  TableDataSource,
  TableFieldValuesResult,
  TableForeignKey,
  TableForeignKeyCompact,
  TableGetInclude,
  TableQueryMetadata,
  TableQueryMetadataCompact,
  TableSchemaId,
  TableSchemaSyncResult,
  TableSelectionResult,
  TableSelectors,
  TableUpdateInput,
  TableVisibilityType,
} from "./domain/table";
export {
  TaskHistory,
  TaskHistoryDetails,
  TaskHistoryStatus,
  TaskRun,
  TaskRunCompact,
  TaskRunEntityType,
  TaskRunStatus,
  TaskRunType,
  TaskRunWithTasks,
} from "./domain/task";
export {
  Timeline,
  TimelineCompact,
  TimelineCreateInput,
  TimelineEvent,
  TimelineEventCompact,
  TimelineEventCreateInput,
  TimelineEventUpdateInput,
  TimelineIcon,
  TimelineUpdateInput,
} from "./domain/timeline";
export {
  isTransformRunFailed,
  isTransformRunTerminal,
  Transform,
  TransformCompact,
  TransformCreateInput,
  TransformDagDirection,
  TransformDagRunResult,
  TransformDagTransform,
  TransformRun,
  TransformRunCompact,
  TransformRunMethod,
  TransformRunResult,
  TransformRunStatus,
  TransformRunSummary,
  TransformRunSummaryCompact,
  TransformRunSummarySortColumn,
  TransformRunSummaryType,
  TransformSourceTableEntry,
  TransformSourceTableEntryInput,
  TransformTarget,
  TransformUpdateInput,
} from "./domain/transform";
export { TransformMemberRun, TransformMemberRunCompact } from "./domain/transform-dag-run";
export {
  TransformIndex,
  TransformIndexColumn,
  TransformIndexCompact,
  TransformIndexDefinition,
  TransformIndexMethod,
  TransformIndexMethodField,
  TransformIndexRequest,
  TransformIndexRequestCompact,
  TransformIndexRequestStatus,
  TransformRequestableIndexes,
} from "./domain/transform-index";
export {
  InspectorField,
  InspectorTable,
  LensAlertTrigger,
  LensCard,
  LensCardDisplay,
  LensCardMetadata,
  LensComplexityLevel,
  LensDrillTrigger,
  LensMetadata,
  LensParams,
  LensSection,
  TransformInspection,
  TransformInspectionStatus,
  TransformLens,
  TransformLensQueryInput,
} from "./domain/transform-inspector";
export {
  TransformJob,
  TransformJobActiveResult,
  TransformJobCompact,
  TransformJobCreateInput,
  TransformJobRunResult,
  TransformJobUpdateInput,
} from "./domain/transform-job";
export {
  PythonLibrary,
  PythonLibraryUpdateInput,
  PythonTestRunError,
  PythonTestRunInput,
  PythonTestRunOutput,
  PythonTestRunResult,
} from "./domain/transform-python";
export {
  TransformTag,
  TransformTagCompact,
  TransformTagCreateInput,
  TransformTagUpdateInput,
} from "./domain/transform-tag";
export {
  DATA_TEST_SCHEMAS,
  DATA_TEST_TYPES,
  DATA_TEST_WITH_LAST_RUN_SCHEMAS,
  type DataTest,
  DataTestColumn,
  DataTestColumnWrite,
  DataTestCompact,
  DataTestDefinition,
  DataTestExpectation,
  DataTestExpectationResult,
  DataTestInput,
  DataTestParameters,
  type DataTestPatch,
  DataTestResultColumn,
  DataTestRow,
  DataTestRun,
  DataTestRunCompact,
  DataTestRunDetail,
  DataTestRunDetailCompact,
  DataTestRunRefusal,
  DataTestRunResult,
  DataTestRunStatus,
  DataTestTable,
  DataTestType,
  type DataTestWithLastRun,
  isDataTestCode,
  testedEntityId,
} from "./domain/data-test";
export {
  TestFixture,
  TestFixtureCompact,
  TestFixtureCreateInput,
  TestFixtureUpdateInput,
} from "./domain/test-fixture";
export {
  TestSuite,
  TestSuiteCompact,
  TestSuiteCreateInput,
  TestSuiteMember,
  TestSuiteMemberStatus,
  TestSuiteRun,
  TestSuiteRunEntry,
  TestSuiteRunRecord,
  TestSuiteRunRecordCompact,
  TestSuiteUpdateInput,
} from "./domain/test-suite";
export { UploadResult, UploadUpdateAction, UploadUpdateResult } from "./domain/upload";
export {
  CurrentUser,
  CurrentUserCompact,
  User,
  UserCompact,
  UserCreateInput,
  UserListStatus,
} from "./domain/user";
export {
  Workspace,
  WorkspaceAddDatabaseInput,
  WorkspaceCompact,
  WorkspaceCreateInput,
  WorkspaceDatabase,
  WorkspaceDatabaseCompact,
  WorkspaceDatabaseStatus,
} from "./domain/workspace";
export { WorkspaceInstance, WorkspaceInstanceCompact } from "./domain/workspace-instance";
export {
  Worktree,
  WorktreeCheckoutInput,
  WorktreeCompact,
  WorktreeCreateInput,
} from "./domain/worktree";
