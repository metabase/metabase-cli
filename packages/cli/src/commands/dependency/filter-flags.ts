import { CardType } from "@metabase/client/domain/card";
import {
  DependencyItemsSortColumn,
  DependencyType,
  DependentsSortColumn,
} from "@metabase/client/domain/dependency";
import { SortDirection } from "@metabase/client/domain/query";
import type {
  DependencyBrokenParams,
  DependencyItemListParams,
} from "@metabase/client/resources/dependency";

import { choiceArg } from "../../runtime/citty";
import { LIST_SEPARATOR, parseEnumCsv } from "../../runtime/csv";
import type { FlagValues } from "../flag-values";
import { listFlag } from "../flags";
import { parseOptionalEnumFlag } from "../parse-enum";
import { parseOptionalText } from "../parse-text";
import { KIND_FEATURE_NOTE } from "./entity";

const sortDirectionFlag = choiceArg(
  {
    type: "string",
    description: `Sort direction: ${SortDirection.options.join("|")} (default: asc)`,
  },
  SortDirection.options,
);

const sharedFilterFlags = {
  "include-personal-collections": {
    type: "boolean",
    description: "Also list content in personal collections, which is left out by default",
  },
  "sort-direction": sortDirectionFlag,
} as const;

const dependentsSortColumnFlag = choiceArg(
  {
    type: "string",
    description: `Sort by: ${DependentsSortColumn.options.join("|")} (default: name)`,
  },
  DependentsSortColumn.options,
);

export const dependentFilterFlags = {
  "dependent-types": listFlag({
    type: "string",
    description: `Comma-separated entity kinds to keep: ${DependencyType.options.join(LIST_SEPARATOR)}. ${KIND_FEATURE_NOTE}`,
  }),
  "dependent-card-types": listFlag({
    type: "string",
    description: `Comma-separated card kinds to keep (narrows card dependents only): ${CardType.options.join(LIST_SEPARATOR)}`,
  }),
  "sort-column": dependentsSortColumnFlag,
  ...sharedFilterFlags,
} as const;

export function readDependentFilters(
  args: FlagValues<typeof dependentFilterFlags>,
): DependencyBrokenParams {
  return {
    "dependent-types": parseEnumCsv(args["dependent-types"], DependencyType, "--dependent-types"),
    "dependent-card-types": parseEnumCsv(
      args["dependent-card-types"],
      CardType,
      "--dependent-card-types",
    ),
    "include-personal-collections": args["include-personal-collections"] ? true : undefined,
    "sort-column": parseOptionalEnumFlag(
      args["sort-column"],
      dependentsSortColumnFlag,
      "--sort-column",
    ),
    "sort-direction": parseOptionalEnumFlag(
      args["sort-direction"],
      sortDirectionFlag,
      "--sort-direction",
    ),
  };
}

export const queryFlag = {
  query: {
    type: "string",
    description:
      "Keep entities whose name or location contains this text (case-insensitive); must not be blank",
  },
} as const;

const itemsSortColumnFlag = choiceArg(
  {
    type: "string",
    description: `Sort by: ${DependencyItemsSortColumn.options.join("|")} (default: name)`,
  },
  DependencyItemsSortColumn.options,
);

export const itemFilterFlags = {
  types: listFlag({
    type: "string",
    description: `Comma-separated entity kinds to list: ${DependencyType.options.join(LIST_SEPARATOR)}. ${KIND_FEATURE_NOTE}`,
  }),
  "card-types": listFlag({
    type: "string",
    description: `Comma-separated card kinds to list (narrows cards only): ${CardType.options.join(LIST_SEPARATOR)}`,
  }),
  ...queryFlag,
  "sort-column": itemsSortColumnFlag,
  ...sharedFilterFlags,
} as const;

export function readItemFilters(
  args: FlagValues<typeof itemFilterFlags>,
): DependencyItemListParams {
  return {
    types: parseEnumCsv(args.types, DependencyType, "--types"),
    "card-types": parseEnumCsv(args["card-types"], CardType, "--card-types"),
    query: parseOptionalText(args.query, "--query"),
    "include-personal-collections": args["include-personal-collections"] ? true : undefined,
    "sort-column": parseOptionalEnumFlag(args["sort-column"], itemsSortColumnFlag, "--sort-column"),
    "sort-direction": parseOptionalEnumFlag(
      args["sort-direction"],
      sortDirectionFlag,
      "--sort-direction",
    ),
  };
}
