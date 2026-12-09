import { useState } from "react";

import { rootTokenStyle } from "./tokens";
import { AppShell, EmptyState, NavItem, PageHeader } from "./ui";

// How an app built from this starter looks (`data-app-ui`, references/visual-design.md):
// - A quiet frame: the white page and the grey wells stay two layers (`bg` and `surfaceSubtle` in
//   src/tokens.ts). Take the accent from the subject or the brand; the shell may take its color too.
// - Color in the content, from src/tones.ts and src/ui.tsx:
//   - A score or status is a `<Pill tone={toneFor(value, { ok, bad, higherIsBetter })}>`, with
//     thresholds from the request or the data's meaning.
//   - A change is a `<Delta value={…} higherIsBetter={…}>`, in tiles, rows and the record.
//   - Each person or company gets an `<Avatar>`, each store or product a `<Swatch>`, each state
//     a `<StatusDot tone=…>` with its words.
//   - The open record (`RecordPane`) has a status pill, why it is on the list, 4 to 6 `facts`, and a
//     `trend`: a small `StaticQuestion` in a `ChartFrame`, or a `<Sparkline>` from a query's rows.
// - Black for the one primary button, the accent for selection and focus, tones for data and state.
// - No zero tiles: a `Stat` that is 0 or empty renders nothing, so say it in the header sentence
//   (`summarySentence` in src/format.ts: "Nothing is out of stock").
// - Each list is sorted by what matters most and shows `limit` rows, with "Show N more". Rows
//   show names joined in the query, through `displayName` in src/format.ts, never a bare id.
const PAGES = [{ id: "overview", label: "Overview" }];

export default function App() {
  const [pageId, setPageId] = useState(PAGES[0].id);

  return (
    <div style={{ minHeight: "100vh", ...rootTokenStyle }}>
      <AppShell
        name="Data app"
        nav={PAGES.map((page) => (
          <NavItem
            key={page.id}
            label={page.label}
            current={page.id === pageId}
            onSelect={() => setPageId(page.id)}
          />
        ))}
      >
        <PageHeader
          title="Overview"
          summary="Build this app from the user's request, starting from the components in src/ui.tsx."
        />
        <EmptyState title="Nothing here yet">
          Add the headline numbers, the list, the open record and its action: each query in a
          QueryPanel, each chart in a ChartFrame, scores in tinted pills, changes as deltas, windows
          from src/periods.ts, values through src/format.ts.
        </EmptyState>
      </AppShell>
    </div>
  );
}
