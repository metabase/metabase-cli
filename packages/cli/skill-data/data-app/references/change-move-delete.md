# Change, move, delete

Every change below is one commit, pushed and imported (`SKILL.md`, _Release_).

- **Turn off:** `mb data-app set-enabled <slug> false`. **Rename:** `name` in `data_app.yaml` (also `description`, `allowed_hosts`); the app's collection keeps its name, `Data App: <slug>`.
- **Outdated:** an app Data Studio lists as _Outdated_ targets an older data-app contract: it won't open for anyone, and only admins see it, until it's migrated. Tell the user; don't change its code ad hoc.
- **Move to another instance:** import the repository there. The app, its collection, questions and actions keep their entity IDs, so the same bundle runs there; an action needs its database's actions toggle on there too. `dist/index.js` changes only through `npm run build`. The app's `.gitignore` keeps `node_modules/` out, and `<repo>/.gitignore` keeps `.env.local` out.
<!-- requires: dataAppSchemaGeneration -->
- **Its tables there:** the import doesn't check that the questions' tables are published on that instance, so the Library content they read goes in the same repository (`git-sync`, "Published table metadata").
  <!-- /requires -->
  <!-- requires: dataAppGeneratedTypeScript, serializationLint -->
- **Its tables there:** the questions and actions name their tables by database, schema and table name, so that instance needs the same ones, with whatever metrics, measures and segments the questions use.
<!-- /requires -->
- **Delete:** confirm with the user, then delete `data_apps/<slug>/`, `collections/data_apps/data_app__<slug>.yaml` and `collections/data_apps/data_app__<slug>/` in a commit of your own, push, and import.
