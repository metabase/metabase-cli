// Behavior, not pages: chart sizing, a data region's states, periods, paging and the controls
// built on them. The page and the parts it is known by are the app's own, in src/components/, from
// the primitives (src/components/ui) and the scales in src/index.css.
export { AppShell, PageHeader, Panel, PanelHead, Split } from "./shell";
export type { Elevation, PageWidth, PanelPadding } from "./shell";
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
export { Article, Chapter, ContentsRail, Figure, readingMinutes, readingPosition } from "./story";
export type { ChapterEntry, ReadingPosition } from "./story";
export { Scale, scaleDomain, scalePosition, scaleTicks, stackLabels } from "./scale";
export type { ScaleDomain, ScaleKind, ScaleMark, ScaleSize } from "./scale";
