import { AppRoot } from "./kit/ui";

// This starter is a plain page: the request picks the layout. Before writing UI (`data-app-ui`,
// its floor and references/visual-design.md):
// 1. Pick the playbook the request's job fits, without stopping to ask: desk, monitor, board,
//    form-tool, story-cards, deck or long-read. Its job, questions and signature hold; its layout
//    is a default, and a better one goes in BRIEF.md's Compositions. `none` only when no playbook's
//    job fits. Read its references/playbook-<name>.md.
// 2. `npm run brief -- --playbook <name or none> --instance <look>` starts BRIEF.md and writes
//    src/look.ts, the instance's look, which you never edit (references/visual-design.md, section 2).
// 3. Fill in every line of BRIEF.md: the compositions and the pick, the look, and the System: the
//    intent, the page as a tree of the parts it draws, and each part.
// 4. Build the page in place of the heading below, Metabase charts first and every query in
//    `QueryPanel`: the parts in src/components/app where they fit (references/components.md), your
//    own from src/components/ui and the theme's scales where they don't. One page has no nav.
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
