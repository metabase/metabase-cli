// The parts a page is composed of. Each holds its own spacing, type and states: compose them, and
// add your own only for what none of them is, from the same primitives (src/components/ui) and
// the type and space scales in src/index.css.
export { AppShell, PageHeader, Panel, PanelHead, Section } from "./shell";
export type { Elevation, PageWidth, PanelPadding, SectionLayout } from "./shell";
export { KpiRow, KpiTile, toneInk } from "./kpi";
export type { KpiChange } from "./kpi";
export { ChartCard, chartHeight } from "./chart-card";
export type { ChartBox, ChartSize, TableSize } from "./chart-card";
export { SegmentedControl } from "./segmented";
export type { SegmentOption, SegmentedSize } from "./segmented";
export { Chevron, DataTable, IdentityCell, Pager, RowAction } from "./data-table";
export type { ChevronDirection, Column, Columns, RowActionKind } from "./data-table";
export { PeriodPicker } from "./period-picker";
export {
  Checklist,
  DecisionPane,
  DeskPanes,
  Ledger,
  QueueItem,
  QueueList,
  Receipt,
  RecordPane,
  StatusChip,
} from "./desk";
export type { Check, CheckState, Decision, LedgerRow, ReceiptLine } from "./desk";
export {
  Article,
  Chapter,
  ContentsRail,
  Figure,
  Num,
  readingMinutes,
  readingPosition,
} from "./story";
export type { ChapterEntry, ReadingPosition } from "./story";
