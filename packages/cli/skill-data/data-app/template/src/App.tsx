import { AppRoot } from "./kit/ui";

// This starter is a plain page: the request picks the layout, and the app builds its own parts.
// Before writing UI (`data-app-ui`, its floor and references/visual-design.md):
// 1. Pick the playbook the request's job fits, without stopping to ask: desk, monitor, board,
//    form-tool, story-cards, deck or long-read. Read its references/playbook-<name>.md.
// 2. `npm run brief -- --playbook <name>` starts BRIEF.md. Write five candidate palettes in it,
//    `npm run roll`, and put the rolled one in src/look.ts (references/visual-design.md, section 2).
// 3. Fill in every line of BRIEF.md: the compositions and the pick, the look, and the System: the
//    intent, the type, space and shape tokens, and each component this app needs.
// 4. Build those components in src/components/ from the tokens, then the page from them in place of
//    the heading below, Metabase charts in `ChartFrame` and every query in `QueryPanel`
//    (src/kit/ui.tsx). A story builds its own parts the same way. One page has no nav.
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
