import { useState } from "react";

import { rootTokenStyle } from "./tokens";
import { AppShell, EmptyState, NavItem, PageHeader } from "./ui";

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
          QueryPanel, each chart in a ChartFrame, windows from src/periods.ts, values through
          src/format.ts.
        </EmptyState>
      </AppShell>
    </div>
  );
}
