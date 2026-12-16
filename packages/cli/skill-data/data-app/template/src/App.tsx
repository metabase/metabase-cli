// This starter is a plain page: the request picks what the app is. Before writing UI (`data-app-ui`,
// its kind and floor, and references/visual-design.md):
// 1. Name the kind the request is for, without stopping to ask: a dashboard (monitor), an internal
//    tool (desk, form-tool, board) or a read-through (long-read, story-cards, deck). Read its
//    references/playbook-<name>.md: the kind's good practice, its layouts by the data's shape and
//    its floor, never a fixed layout.
// 2. `npm run brief -- --playbook <name or none> --instance <look>` starts BRIEF.md and writes
//    src/look.ts, the instance's look, which you never edit (references/visual-design.md, section 2).
// 3. Fill in every line of BRIEF.md: the job, the layout and your own idea for this app.
// 4. Build it in place of the heading below, Metabase charts first, from src/components/ui, the
//    template's behavior (references/components.md) and parts of your own. One page has no nav.
// 5. Polish the page the preview drew: `npm run check:render` with `npm run dev` running
//    (references/visual-design.md, Before handoff).
// 6. End your final message with BRIEF.md's "Tell the user" line: what you built and why.
export default function App() {
  return (
    <div style={{ padding: 24 }}>
      <h1>Hello, data app</h1>

      <p>Edit src/App.tsx to begin.</p>
    </div>
  );
}
