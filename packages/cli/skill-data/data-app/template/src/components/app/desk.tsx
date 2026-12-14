import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Tone } from "@/kit/tones";
import { useNarrow } from "@/kit/ui";

import { Chevron } from "./data-table";
import { Panel } from "./shell";

interface DeskPanesProps {
  list: ReactNode;
  // The picked item as its document (`RecordPane`).
  record: ReactNode;
  // The `DecisionPane`; leave it out for a record with nothing to decide.
  decision?: ReactNode;
  // On a phone the list shows alone until a row is picked; `onBack` returns to it.
  picked: boolean;
  onBack: () => void;
}

// List, record and decision side by side; the list and the decision stay in view while the record
// scrolls. On a phone: the list, or the picked item with a way back.
export function DeskPanes({ list, record, decision, picked, onBack }: DeskPanesProps) {
  const narrow = useNarrow();
  if (narrow) {
    if (!picked) {
      return <div className="flex flex-col gap-region">{list}</div>;
    }
    return (
      <div className="flex flex-col gap-region">
        <Button variant="ghost" onClick={onBack} className="h-9 self-start px-2 text-ink-secondary">
          <Chevron direction="previous" />
          Back to the list
        </Button>
        {record}
        {decision}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "grid items-start gap-5 md:gap-6",
        decision === undefined
          ? "md:grid-cols-[minmax(17.5rem,22.5rem)_minmax(0,1fr)]"
          : "md:grid-cols-[minmax(17.5rem,22.5rem)_minmax(0,1fr)_minmax(18.75rem,23.75rem)]",
      )}
    >
      <div className="md:sticky md:top-4">{list}</div>
      <div className="mx-auto w-full max-w-record min-w-0">{record}</div>
      {decision !== undefined && <div className="md:sticky md:top-4">{decision}</div>}
    </div>
  );
}

interface QueueListProps {
  // The count and what it counts: "72 waiting".
  count: string;
  // A `SegmentedControl` such as "Pending · Decided", so decided rows stay a click away.
  control?: ReactNode;
  // What the rows are, for a screen reader: "Reorder requests".
  label: string;
  // `QueueItem`s, most urgent first.
  children: ReactNode;
  // A `Pager` under the rows once they run past a page.
  pager?: ReactNode;
}

export function QueueList({ count, control, label, children, pager }: QueueListProps) {
  return (
    <Panel padding="flush" className="p-2">
      <div className="flex items-center justify-between gap-3 px-3 pt-2 pb-2.5">
        <span className="text-body font-semibold">{count}</span>
        {control}
      </div>
      <ul aria-label={label} className="flex flex-col gap-0.5">
        {children}
      </ul>
      {pager && <div className="px-1 pt-2 pb-1">{pager}</div>}
    </Panel>
  );
}

interface QueueItemProps {
  name: string;
  // Why it is here and how long it has waited, joined by " · ": "Arrived damaged · 2 d".
  detail: string;
  // The figure the reader decides on, formatted.
  figure?: string;
  // The category the reader scans by, as its chart color: `tokens.charts[i]`, `i` the category's
  // place among its distinct values sorted, so it keeps its color on every page.
  marker?: string;
  picked: boolean;
  onPick: () => void;
}

// One row of the queue: a button across the list, its marker, two lines and the figure.
export function QueueItem({ name, detail, figure, marker, picked, onPick }: QueueItemProps) {
  return (
    <li>
      <button
        type="button"
        aria-current={picked}
        onClick={onPick}
        className="grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring aria-current:bg-brand-subtle"
      >
        {marker === undefined ? (
          <span />
        ) : (
          <span
            className="size-3 rounded-[3px]"
            style={{ background: marker }}
            aria-hidden="true"
          />
        )}
        <span className="flex min-w-0 flex-col">
          <span className={cn("truncate font-semibold", picked && "font-bold")}>{name}</span>
          <span className="truncate text-label text-ink-secondary">{detail}</span>
        </span>
        {figure !== undefined && (
          <span className="font-semibold whitespace-nowrap tabular-nums">{figure}</span>
        )}
      </button>
    </li>
  );
}

const STATUS_CHIP: Record<Tone, string> = {
  positive: "bg-positive-subtle text-positive-ink",
  warning: "bg-warning-subtle text-warning-ink",
  negative: "bg-negative-subtle text-negative-ink",
  info: "bg-brand-subtle text-brand-ink",
  neutral: "bg-surface-subtle text-ink-secondary",
};

interface StatusChipProps {
  tone: Tone;
  children: ReactNode;
}

// A state in words on its pale fill. Marks the rows that differ, never every row.
export function StatusChip({ tone, children }: StatusChipProps) {
  return (
    <Badge className={cn("h-6 rounded-md px-2 text-label", STATUS_CHIP[tone])}>{children}</Badge>
  );
}

interface RecordPaneProps {
  // What kind of document it is: "Reorder request", "Refund".
  kind: string;
  // Its name or number: "Order #10512".
  title: string;
  // A `StatusChip` beside the title.
  status?: ReactNode;
  // One line placing it: who, when, where.
  meta?: string;
  loading?: boolean;
  // The document's body: a `Receipt`, a `Ledger`, a small chart, the customer's own words.
  children: ReactNode;
}

// The picked item drawn as the document it is, generous inside, its title in the display face.
export function RecordPane({ kind, title, status, meta, loading, children }: RecordPaneProps) {
  return (
    <Panel padding="document">
      <article aria-label={`${kind}: ${title}`} className="flex flex-col gap-6">
        <header className="flex flex-col gap-1.5">
          <span className="text-kicker text-ink-secondary uppercase">{kind}</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="font-heading text-2xl font-bold tracking-tight">{title}</h2>
            {status}
          </div>
          {meta && <p className="text-body text-ink-secondary">{meta}</p>}
        </header>
        {loading ? <Skeleton className="h-64 w-full rounded-lg" /> : children}
      </article>
    </Panel>
  );
}

export interface LedgerRow {
  label: string;
  value: ReactNode;
  // Codes and amounts in monospace.
  mono?: boolean;
}

interface LedgerProps {
  rows: readonly LedgerRow[];
}

// What was asked, how much, by whom, when: label and value, one per line.
export function Ledger({ rows }: LedgerProps) {
  return (
    <dl className="flex flex-col">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-baseline justify-between gap-6 border-b border-border py-2.5 last:border-b-0"
        >
          <dt className="text-ink-secondary">{row.label}</dt>
          <dd className={cn("text-right font-medium", row.mono && "font-mono tabular-nums")}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface ReceiptLine {
  label: string;
  // Formatted: "$189.00", "40 kg".
  amount: string;
  // A line that differs from what it should agree with: struck through, in the negative ink.
  differs?: boolean;
}

interface ReceiptProps {
  lines: readonly ReceiptLine[];
  total: ReceiptLine;
}

// An order, a refund or a bill as its receipt: monospace amounts, dashed rules, the total heavier.
export function Receipt({ lines, total }: ReceiptProps) {
  return (
    <div className="font-mono text-body tabular-nums">
      <ul className="flex flex-col gap-1.5 border-y border-dashed border-border-strong py-3">
        {lines.map((line) => (
          <li
            key={line.label}
            className={cn(
              "flex justify-between gap-6",
              line.differs && "text-negative-ink line-through",
            )}
          >
            <span className="min-w-0 truncate">{line.label}</span>
            <span className="whitespace-nowrap">{line.amount}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-6 pt-3 font-bold">
        <span>{total.label}</span>
        <span className="whitespace-nowrap">{total.amount}</span>
      </p>
    </div>
  );
}

export type CheckState = "pass" | "warn" | "stop" | "pending";

export interface Check {
  state: CheckState;
  // The rule as it applies to this record: "$14 above the $200 review threshold".
  text: string;
}

const CHECK_INK: Record<CheckState, string> = {
  pass: "text-ink",
  warn: "text-warning-ink",
  stop: "text-negative-ink",
  pending: "text-ink-secondary",
};

const CHECK_PATH: Record<CheckState, string> = {
  pass: "M3.5 8.5 6.5 11.5 12.5 4.5",
  warn: "M8 3.5v5.5M8 12v.5",
  stop: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  pending: "",
};

interface CheckMarkProps {
  state: CheckState;
}

function CheckMark({ state }: CheckMarkProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0"
      aria-hidden="true"
    >
      {state === "pending" ? <circle cx="8" cy="8" r="5" /> : <path d={CHECK_PATH[state]} />}
    </svg>
  );
}

const CHECK_WORD: Record<CheckState, string> = {
  pass: "Met",
  warn: "Warning",
  stop: "Not met",
  pending: "Pending",
};

interface ChecklistProps {
  checks: readonly Check[];
}

// The rules the decision rests on, each worked out from the record, with how many are met.
export function Checklist({ checks }: ChecklistProps) {
  const met = checks.filter((check) => check.state === "pass").length;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-card-title">
        Review checklist{" "}
        <span className="font-normal text-ink-secondary tabular-nums">
          · {met} of {checks.length} met
        </span>
      </p>
      <ul className="flex flex-col gap-1.5">
        {checks.map((check) => (
          <li key={check.text} className={cn("flex gap-2", CHECK_INK[check.state])}>
            <CheckMark state={check.state} />
            <span className="sr-only">{CHECK_WORD[check.state]}: </span>
            <span>{check.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface Decision {
  // Named for what happens: "Approve 40 kg", "Reject".
  label: string;
  // Leave it out for a `submit` that saves through its form's `onSubmit`.
  onClick?: () => void;
  // `submit` inside a `<form onSubmit>`, so Enter in a field saves too.
  type?: "button" | "submit";
  pending?: boolean;
  disabled?: boolean;
}

interface DecisionPaneProps {
  // The `Checklist`, at the top.
  checks?: ReactNode;
  // The fields the action takes, labels above them.
  children?: ReactNode;
  // The decision the pane exists for.
  primary: Decision;
  // At most one alternative: "Reject", "Skip".
  alternative?: Decision;
  // When a check stops the item, the safer decision takes the fill: set `safer` to "alternative".
  safer?: "primary" | "alternative";
  // Names the action and what it saves: 'Runs "Record refund decision" · saves review status'.
  caption: string;
  // After a decision, what was decided in words, with an Undo when the action can run back.
  status?: string;
  onUndo?: () => void;
}

// Decide in one click and know what happened: the checklist, the fields, one filled button and one
// framed, the action named under them, and the outcome in words.
export function DecisionPane({
  checks,
  children,
  primary,
  alternative,
  safer = "primary",
  caption,
  status,
  onUndo,
}: DecisionPaneProps) {
  const primaryFilled = safer === "primary";
  return (
    <Panel padding="flush" className="gap-5 p-5">
      {checks}
      {children && <div className="flex flex-col gap-3">{children}</div>}
      <div className="flex flex-col gap-2">
        <div className={cn("grid gap-2", alternative && "grid-cols-[2fr_3fr]")}>
          {alternative && (
            <Button
              variant={primaryFilled ? "outline" : "default"}
              type={alternative.type ?? "button"}
              onClick={alternative.onClick}
              disabled={alternative.disabled === true || alternative.pending === true}
              aria-busy={alternative.pending === true}
              className="h-10"
            >
              {alternative.label}
            </Button>
          )}
          <Button
            variant={primaryFilled ? "default" : "outline"}
            type={primary.type ?? "button"}
            onClick={primary.onClick}
            disabled={primary.disabled === true || primary.pending === true}
            aria-busy={primary.pending === true}
            className="h-10"
          >
            {primary.label}
          </Button>
        </div>
        <p className="text-label text-ink-secondary">{caption}</p>
      </div>
      <div role="status" className="empty:hidden">
        {status && (
          <p className="flex flex-wrap items-baseline gap-x-2 text-body">
            {status}
            {onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="font-semibold text-brand-ink underline-offset-2 hover:underline"
              >
                Undo
              </button>
            )}
          </p>
        )}
      </div>
    </Panel>
  );
}
