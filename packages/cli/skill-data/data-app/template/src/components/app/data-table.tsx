import { cn } from "@/lib/utils";
import { useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatNumber } from "@/kit/format";
import { useNarrow } from "@/kit/ui";

import { PanelHead } from "./shell";

export const LIST_PAGE_SIZE = 10;
// A phone shows the identity and one more column.
const PHONE_COLUMNS = 2;

type ChevronDirection = "previous" | "next";

interface ChevronProps {
  direction: ChevronDirection;
}

export function Chevron({ direction }: ChevronProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === "previous" ? "M8.5 3 4.5 7l4 4" : "M5.5 3l4 4-4 4"} />
    </svg>
  );
}

interface PagerProps {
  // Zero-based.
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

export function Pager({ page, pageSize, total, onPage }: PagerProps) {
  const first = page * pageSize + 1;
  const last = Math.min(total, (page + 1) * pageSize);
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  return (
    <div className="flex items-center justify-end gap-1">
      <span className="mr-1 text-label whitespace-nowrap text-ink-secondary tabular-nums">
        {formatNumber(first)}–{formatNumber(last)} of {formatNumber(total)}
      </span>
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        <Chevron direction="previous" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label="Next page"
        disabled={page >= lastPage}
        onClick={() => onPage(page + 1)}
      >
        <Chevron direction="next" />
      </Button>
    </div>
  );
}

export type RowActionKind = "main" | "second";

interface RowActionProps {
  children: ReactNode;
  kind?: RowActionKind;
  onClick: () => void;
  pending?: boolean;
  disabled?: boolean;
}

export function RowAction({ children, kind = "main", onClick, pending, disabled }: RowActionProps) {
  return (
    <Button
      variant={kind === "main" ? "outline" : "ghost"}
      onClick={onClick}
      disabled={disabled === true || pending === true}
      aria-busy={pending === true}
      className="h-8 px-3 max-sm:px-2"
    >
      {children}
    </Button>
  );
}

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "start" | "end";
}

// The first column is the row's identity; at most three more, which a phone drops past the second.
export type TableColumns<Row> =
  | readonly [Column<Row>]
  | readonly [Column<Row>, Column<Row>]
  | readonly [Column<Row>, Column<Row>, Column<Row>]
  | readonly [Column<Row>, Column<Row>, Column<Row>, Column<Row>];

// Rows picked to act on together. Once one is picked, the head says how many beside `actions`, in
// the caption's place, so the bulk actions sit with the rows they act on.
export interface RowPicking<Row> {
  picked: ReadonlySet<string>;
  onChange: (picked: ReadonlySet<string>) => void;
  name: (row: Row) => string;
  actions: ReactNode;
}

interface DataTableProps<Row> {
  title: string;
  caption?: ReactNode;
  control?: ReactNode;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  columns: TableColumns<Row>;
  actions?: (row: Row) => ReactNode;
  picking?: RowPicking<Row>;
  pageSize?: number;
}

const PICK_CELL = "w-px py-2 pr-0 pl-3.5 sm:pl-5";
// The identity wraps when the row runs short of room, as on a phone, so the row's buttons stay in
// the card rather than past its edge.
const IDENTITY_CELL = "whitespace-normal";
const PICK_BOX = "size-4 align-middle accent-brand";

export function DataTable<Row>({
  title,
  caption,
  control,
  rows,
  rowKey,
  columns,
  actions,
  picking,
  pageSize = LIST_PAGE_SIZE,
}: DataTableProps<Row>) {
  const narrow = useNarrow();
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const shownPage = Math.min(page, lastPage);
  const shownRows = rows.slice(shownPage * pageSize, (shownPage + 1) * pageSize);
  const shownColumns = narrow ? columns.slice(0, PHONE_COLUMNS) : columns;
  const pickedCount = picking?.picked.size ?? 0;
  const shownKeys = shownRows.map(rowKey);
  const allShownPicked =
    picking !== undefined &&
    shownKeys.length > 0 &&
    shownKeys.every((key) => picking.picked.has(key));
  const pick = (keys: readonly string[], on: boolean) => {
    if (picking === undefined) {
      return;
    }
    const next = new Set(picking.picked);
    for (const key of keys) {
      if (on) {
        next.add(key);
      } else {
        next.delete(key);
      }
    }
    picking.onChange(next);
  };
  const bulk =
    picking !== undefined && pickedCount > 0 ? (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label text-ink-secondary tabular-nums">
          {formatNumber(pickedCount)} picked
        </span>
        {picking.actions}
      </div>
    ) : null;
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-xl bg-surface shadow-card in-data-[elevation=hairline]:shadow-none in-data-[elevation=hairline]:ring-1 in-data-[elevation=hairline]:ring-border"
    >
      <PanelHead
        title={title}
        caption={caption}
        control={bulk ?? control}
        className="mb-1 px-3.5 pt-3.5 sm:px-5 sm:pt-[18px]"
      />
      <Table>
        <TableHeader>
          <TableRow className="border-border-strong hover:bg-transparent">
            {picking && (
              <TableHead className={PICK_CELL}>
                <input
                  type="checkbox"
                  aria-label="Pick every row on this page"
                  checked={allShownPicked}
                  onChange={(event) => pick(shownKeys, event.target.checked)}
                  className={PICK_BOX}
                />
              </TableHead>
            )}
            {shownColumns.map((column) => (
              <TableHead
                key={column.header}
                className={cn(
                  "h-9 px-3 text-xs font-medium text-ink-secondary first:pl-3.5 last:pr-3.5 sm:first:pl-5 sm:last:pr-5",
                  column.align === "end" && "text-right",
                )}
              >
                {column.header}
              </TableHead>
            ))}
            {actions && (
              <TableHead className="h-9 px-3 pr-3.5 sm:pr-5">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shownRows.map((row) => (
            <TableRow key={rowKey(row)} className="border-border hover:bg-surface-hover">
              {picking && (
                <TableCell className={PICK_CELL}>
                  <input
                    type="checkbox"
                    aria-label={`Pick ${picking.name(row)}`}
                    checked={picking.picked.has(rowKey(row))}
                    onChange={(event) => pick([rowKey(row)], event.target.checked)}
                    className={PICK_BOX}
                  />
                </TableCell>
              )}
              {shownColumns.map((column, index) => (
                <TableCell
                  key={column.header}
                  className={cn(
                    "px-2 py-2.5 first:pl-3.5 last:pr-3.5 sm:px-3 sm:first:pl-5 sm:last:pr-5",
                    index === 0 && IDENTITY_CELL,
                    column.align === "end" && "text-right tabular-nums",
                  )}
                >
                  {column.cell(row)}
                </TableCell>
              ))}
              {actions && (
                <TableCell className="px-2 py-2 pr-3.5 text-right sm:px-3 sm:pr-5">
                  <span className="inline-flex gap-1 sm:gap-1.5">{actions(row)}</span>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > pageSize && (
        <div className="border-t border-border px-3.5 py-2.5 sm:px-5">
          <Pager page={shownPage} pageSize={pageSize} total={rows.length} onPage={setPage} />
        </div>
      )}
    </section>
  );
}
