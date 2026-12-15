import { AppRoot } from "./kit/ui";

// This starter is a plain page: the request picks what the app is. Before writing UI (`data-app-ui`,
// its kind and floor, and references/visual-design.md):
// 1. Name the kind the request is for, without stopping to ask: a dashboard (monitor), an internal
//    tool (desk, form-tool, board) or a read-through (long-read, story-cards, deck). Read its
//    references/playbook-<name>.md: the kind's good practice and its floor, never a layout.
// 2. `npm run brief -- --playbook <name or none> --instance <look>` starts BRIEF.md and writes
//    src/look.ts, the instance's look, which you never edit (references/visual-design.md, section 2).
// 3. Fill in every line of BRIEF.md: the job and your own idea for this app.
// 4. Build it in place of the heading below, Metabase charts first, from src/components/ui, the
//    template's behavior (references/components.md) and parts of your own. One page has no nav.
// 5. `npm run check:design`, and fix every FAIL.
// 6. End your final message with BRIEF.md's "Tell the user" line: what you built and why.
export default function App() {
  return (
    <AppRoot>
      <main>
        <h1>Data app</h1>
      </main>
    </AppRoot>
  );
}
