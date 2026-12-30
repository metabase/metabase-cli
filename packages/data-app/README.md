# @metabase/data-app

The logic that works on the files of a Metabase data app, outside any command: [`@metabase/cli`](https://www.metabase.com/docs/latest/installation-and-operation/metabase-cli) runs on it, and an application that keeps data apps in a repository of its own can install it.

```sh
npm install @metabase/data-app @metabase/client zod
```

`zod` is a peer dependency because the functions here take the caller's schemas. `@metabase/client` is an optional peer: the main entry works without it, and every other entry needs it for the typed errors it throws. An application that has the client needs a version in the peer range, because npm refuses the install otherwise.

## Entries

- `@metabase/data-app` answers what a new app's files are and where they go, and leaves the writing to the caller. It imports no `node:` module.
  - `dataAppPaths(slug)` names the app's folder, manifest, bundle, collection file and collection folder.
  - `templateFiles({ slug, template })` turns a template's files into the app's: it names the package after the slug in `package.json` and `package-lock.json`, and writes the template's `gitignore` and `package-lock` as `.gitignore` and `package-lock.json`, names that npm or electron-builder would leave out of what they package.
  - `manifestFiles({ slug, name, entityId, collectionEntityId, allowedActions })` makes the file of the app's collection and its `data_app.yaml`. An `allowedActions` of `null` leaves `allowed_actions` out, for a Metabase that doesn't know the key.
- `@metabase/data-app/generate` prepares what Metabase generates an app's files from, and turns its answer into changes. It imports no `node:` module and starts no process. `generatesFromExports(server)` tells which way a server generates.
  - From the app's TypeScript exports to the YAML files of its questions and actions: `definitionsCommand(kind)` answers the `node` command that loads `src/metabase.queries.ts` or `src/metabase.actions.ts` in the app's folder, `queryExportsInput(stdout, collection)` and `actionExportsInput(stdout, collection)` turn what it prints into the input of `client.dataApp.generateQueries` and `client.dataApp.generateActions`, and `collectionChanges({ slug, model, existing, generated })` answers the paths to remove and the files to write. Remove `removed` before you write `files`: on a disk that ignores case, a stale `Foo.yaml` and a new `foo.yaml` are one file, so a removal after the write would delete the new one.
  - From those YAML files to the TypeScript: `queryFilesInput(client, questions)` and `actionFilesInput(client, actions)` make the input from the entities `readDataAppEntities` reads with the schemas `SerializedQuestion` and `SerializedImplicitAction`, and have the instance resolve their tables and fields. `entityExports` names the export of each entity.
- `@metabase/data-app/node` works on a repository on disk, whose root each function takes.
  - `scaffoldDataApp({ root, slug, templateDir, entityId, collectionEntityId })` writes a new app from a template folder into a missing or empty folder that is not itself a link, and `ignoreLocalEnv(root)` adds `.env.local`, which holds the dev preview's API key, to the repository's `.gitignore`.
  - `readDataAppCollection(root, slug)` reads the collection the app's `data_app.yaml` names, and `readDataAppEntities(root, slug, model, schema)` the questions or actions of that collection.
  - `loadQueryExports({ root, slug, run, signal })` and `loadActionExports({ root, slug, run, signal })` load the app's TypeScript. The caller's `run` starts the process, so its timeout and environment are the caller's.
  - `writeCollectionFiles({ root, slug, model, generated })` replaces the app's question or action files, also one that is read-only or a link to an existing file, `writeSchemaFiles(root, slug, files)` writes its `src/metabase.schema.ts`, and `writeDefinitionsFile(root, slug, file)` its `src/metabase.queries.ts` or `src/metabase.actions.ts`.
- `@metabase/data-app/errors` holds `NodeNotFoundError` and `DefinitionsLoadError`, which the two loaders throw. Both extend the client's `ConfigError`.
- `@metabase/data-app/yaml` parses YAML into a value a Zod schema accepts (`parseYaml`, `parseYamlResult`), and parses a serialized Metabase file as Metabase reads it (`parseMetabaseYaml`).
- `@metabase/data-app/entities` reads serialized entities from disk: `listYamlFiles` lists the YAML files under the given paths, `parseEntity` holds one entity to a schema, and `readEntities` answers the entities of one model, each with its file.

Every path the main entry and `collectionChanges` answer is relative to the repository's root and separated by `/`. Their caller mints the entity IDs, checks the slug with `DataAppSlug` of `@metabase/client/domain/data-app`, and gives `templateFiles` paths that stay in the template's folder: a `..` segment is kept as it is. The `node` entry checks the slug itself.

```ts
import { manifestFiles, templateFiles } from "@metabase/data-app";

const template = [{ path: "package.json", contents: '{ "name": "template" }' }];

const files = [
  ...templateFiles({ slug: "sales-overview", template }),
  ...manifestFiles({
    slug: "sales-overview",
    name: "Sales overview",
    entityId: "V1StGXR8_Z5jdHi6B-myT",
    collectionEntityId: "Uakgb_J5m9g-0JDMbcJqL",
    allowedActions: [],
  }),
];
```

```ts
import { readEntities } from "@metabase/data-app/entities";
import { z } from "zod";

const Card = z.object({ entity_id: z.string(), name: z.string() });

const cards = await readEntities(["collections"], "Card", Card);
```

Generation can be split between processes, so that the one that runs the app's code holds no API key. The first one loads the TypeScript, the second one calls Metabase, and the first one writes the changes:

```ts
import {
  collectionChanges,
  definitionsCommand,
  queryExportsInput,
} from "@metabase/data-app/generate";

const { command, args } = definitionsCommand("queries");
// Run it in the app's folder, and send what it prints to the process that holds the client.
const input = queryExportsInput(stdout, collection);
const generated = await client.dataApp.generateQueries(input);
// Send the answer back.
const { removed, files } = collectionChanges({ slug, model: "Card", existing, generated });
// Remove `removed` first, then write `files`.
```

## Errors

`ConfigError` and `ValidationError` come from `@metabase/client/errors`.

- `parseYaml` throws `ConfigError` for broken YAML and `ValidationError` for a value the schema rejects, and `parseYamlResult` returns the same errors. Their messages name the input only when the caller passes its `source`.
- `parseMetabaseYaml` throws `ValidationError` for broken YAML and for a character Metabase would read as a line break. `parseEntity` throws `ValidationError` for a value the schema rejects. Both messages name the file.
- `listYamlFiles` throws `ConfigError` for a given path that doesn't exist. `readEntities` does too, and throws `ValidationError`, naming the file, for one that is broken YAML, holds no serialized entity, or holds an entity of the model that the schema rejects.
- Every function of the `node` entry that takes a slug throws `ConfigError` for one `DataAppSlug` rejects. `scaffoldDataApp` also throws it for an app folder that is a link, is no directory or isn't empty.
- `readDataAppCollection` throws `ConfigError` for a `data_app.yaml` that is missing or broken YAML, and `ValidationError` for one that names no collection. `readDataAppEntities` and the two loaders do too. `readDataAppEntities` also throws what `readEntities` does, and `ConfigError` for a file in the app's collection folder that belongs to no collection or to another.
- `loadQueryExports` and `loadActionExports` throw `NodeNotFoundError` without a `node`, and `DefinitionsLoadError` when the app's TypeScript doesn't load. Like `queryExportsInput` and `actionExportsInput`, they throw `ConfigError` for output that isn't JSON and `ValidationError` for exports of another shape.
- `entityExports` throws `ConfigError` for a name that gives no export and for two that give one. `queryFilesInput` and `actionFilesInput` do too, and pass on the client's error for a request that fails.

Any other file system error, such as `EACCES`, passes through as it is. So does the error of `JSON.parse` or Zod for a template whose `package.json` or `package-lock.json` isn't the JSON npm writes, from `templateFiles` and `scaffoldDataApp`.
