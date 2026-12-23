// This starter is a plain page: the request picks what the app is. Before writing UI (`data-app-ui`,
// its floor, and references/visual-design.md):
// 1. `npm run brief -- --playbook none --instance <look>` starts BRIEF.md and writes src/look.ts,
//    the instance's look, which you never edit (references/visual-design.md, section 1).
// 2. Fill in every line of BRIEF.md: the job and your own idea for this app.
// 3. Build it in place of the heading below, Metabase charts first, from src/components/ui, the
//    template's behavior (references/components.md) and parts of your own. One page has no nav.
// 4. Polish the page the preview drew: `npm run check:render` with `npm run dev` running
//    (references/visual-design.md, Before handoff).
// 5. End your final message with BRIEF.md's "Tell the user" line: what you built and why.
export default function App() {
  return (
    <div style={{ padding: 24 }}>
      <h1>Hello, data app</h1>

      <p>Edit src/App.tsx to begin.</p>
    </div>
  );
}
