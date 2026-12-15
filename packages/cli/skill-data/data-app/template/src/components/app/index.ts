// Parts to build a page from, each holding its own spacing, type and states: use the ones that fit,
// and build your own in src/components/ from the primitives (src/components/ui) and the scales in
// src/index.css where they don't.
export { AppShell, Columns, Lead, PageHeader, Panel, PanelHead, Section, Split } from "./shell";
export type { ColumnsLayout, Elevation, PageWidth, PanelPadding } from "./shell";
export { KpiRow, KpiTile, toneInk } from "./kpi";
export type { KpiChange } from "./kpi";
export { Chart, ChartCard, chartHeight } from "./chart-card";
export type { ChartSize, ChartSpec, TableSize } from "./chart-card";
export { LoadError } from "./load-error";
export type { LoadErrorPlacement } from "./load-error";
export { Num } from "./num";
export { FigureList, Legend, LegendSkeleton } from "./legend";
export type { FigureEntry, LegendItem } from "./legend";
export { SegmentedControl } from "./segmented";
export type { SegmentOption, SegmentedSize } from "./segmented";
export { Chevron, DataTable, LIST_PAGE_SIZE, Pager, RowAction } from "./data-table";
export type { ChevronDirection, Column, RowActionKind, TableColumns } from "./data-table";
export { PeriodPicker } from "./period-picker";
export { RangeBar } from "./range-bar";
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
export { Article, Chapter, ContentsRail, Figure, readingMinutes, readingPosition } from "./story";
export type { ChapterEntry, ReadingPosition } from "./story";
export { Scale, scaleDomain, scalePosition, scaleTicks, stackLabels } from "./scale";
export type { ScaleDomain, ScaleKind, ScaleMark, ScaleSize } from "./scale";
