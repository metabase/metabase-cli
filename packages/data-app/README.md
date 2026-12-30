# @metabase/data-app

The logic that works on the files of a Metabase data app, outside any command: [`@metabase/cli`](https://www.metabase.com/docs/latest/installation-and-operation/metabase-cli) runs on it, and an application that keeps data apps in a repository of its own can install it.

```sh
npm install @metabase/data-app @metabase/client zod
```

`zod` is a peer dependency because the functions here take the caller's schemas, and `@metabase/client` is one because they throw its typed errors, which are then instances of the caller's own classes.

## Entries

- `@metabase/data-app/yaml` parses YAML into a value a Zod schema accepts (`parseYaml`, `parseYamlResult`), and parses a serialized Metabase file as Metabase reads it (`parseMetabaseYaml`).
- `@metabase/data-app/entities` reads serialized entities from disk: `listYamlFiles` lists the YAML files under the given paths, `parseEntity` holds one entity to a schema, and `readEntities` answers the entities of one model, each with its file.

```ts
import { readEntities } from "@metabase/data-app/entities";
import { z } from "zod";

const Card = z.object({ entity_id: z.string(), name: z.string() });

const cards = await readEntities(["collections"], "Card", Card);
```

## Errors

`ConfigError` and `ValidationError` come from `@metabase/client/errors`.

- `parseYaml` throws `ConfigError` for broken YAML and `ValidationError` for a value the schema rejects, and `parseYamlResult` returns the same errors. Their messages name the input only when the caller passes its `source`.
- `parseMetabaseYaml` throws `ValidationError` for broken YAML and for a character Metabase would read as a line break. `parseEntity` throws `ValidationError` for a value the schema rejects. Both messages name the file.
- `listYamlFiles` throws `ConfigError` for a given path that doesn't exist. `readEntities` does too, and throws `ValidationError`, naming the file, for one that is broken YAML, holds no serialized entity, or holds an entity of the model that the schema rejects.

Any other file system error, such as `EACCES`, passes through as it is.
