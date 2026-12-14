import { AppRoot } from "./kit/ui";

// This starter is a plain page: the request picks the layout, composed from the template's design
// system. Before writing UI (`data-app-ui`, its floor and references/visual-design.md):
// 1. Pick the playbook the request's job fits, without stopping to ask: desk, monitor, board,
//    form-tool, story-cards, deck or long-read. Read its references/playbook-<name>.md.
// 2. `npm run brief -- --playbook <name> --instance <look>` starts BRIEF.md and writes src/look.ts,
//    the instance's look, which you never edit (references/visual-design.md, section 2).
// 3. Fill in every line of BRIEF.md: the compositions and the pick, the look, and the System: the
//    intent, the page as a tree of components, and each component it draws.
// 4. Compose the page from src/components/app (references/components.md) in place of the heading
//    below, Metabase charts in `ChartCard` and every query in `QueryPanel`. Build only what no
//    component is, from the primitives in src/components/ui. One page has no nav.
// 5. `npm run check:design`, and fix every FAIL.
// 6. End your final message with BRIEF.md's "Tell the user" line: the playbook you built and why.
export default function App() {
  return (
    <AppRoot>
      <main>
        <h1>Data app</h1>
      </main>
    </AppRoot>
  );
}
