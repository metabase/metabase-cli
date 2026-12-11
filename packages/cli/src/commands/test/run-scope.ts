import type { DataTestType } from "@metabase/client/domain/data-test";

import { CodedConfigError } from "../../runtime/coded-config-error";
import { parseTestRef, parseTypeFlag } from "../test-ref";

export interface RunScope {
  type: DataTestType;
  testId: number | undefined;
}

export function runScope(id: string | undefined, type: string | undefined): RunScope {
  const ref = id === undefined ? null : parseTestRef(id);
  const onlyType = parseTypeFlag(type, id, ref);
  if (ref !== null) {
    return { type: ref.type, testId: ref.id };
  }
  if (onlyType !== null) {
    return { type: onlyType, testId: undefined };
  }
  throw new CodedConfigError(
    "usage.missing-argument",
    "pass --id for the runs of one test, or --type for those of a test type",
  );
}
