import { useState } from "react";

import { rootTokenStyle } from "./tokens";
import { AppShell, EmptyState, NavItem, PageHeader } from "./ui";

// This starter names no layout: the request picks it. Before writing UI (`data-app-ui`, its floor
// and references/visual-design.md):
// 1. Pick the playbook the request's job fits, without stopping to ask: desk, monitor, board,
//    form-tool, story-cards, deck or long-read. Read its references/playbook-<name>.md.
// 2. `npm run look -- --name "<app name>" --playbook <name> --request "<the request>"` deals three
//    looks and starts BRIEF.md. Pick the look that carries the request: `npm run look -- --use <look>`.
// 3. Fill in every line of BRIEF.md: two or three compositions of the playbook for this request,
//    the one that fits the job best and why, the mirror test, the signature object and the look.
// 4. Build that composition in place of the region below, from the parts in src/ui.tsx for an app
//    or src/story.tsx for a story (a story drops `AppShell`).
// 5. `npm run check:design`, and fix every FAIL.
// 6. End your final message with BRIEF.md's "Tell the user" line: the playbook you built and why.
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
        <PageHeader title="Overview" />
        <EmptyState title="Nothing here yet">
          Pick a playbook and a look, fill in BRIEF.md, then build it here.
        </EmptyState>
      </AppShell>
    </div>
  );
}
