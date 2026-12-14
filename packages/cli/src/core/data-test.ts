import { z } from "zod";

import {
  DATA_TEST_SCHEMAS,
  DATA_TEST_TYPES,
  type DataTestType,
} from "@metabase/client/domain/data-test";
import { HttpError } from "@metabase/client/http/errors";
import { CapabilityError, type RequirementReason } from "@metabase/client/version/capability-error";
import type { FeatureName } from "@metabase/client/version/features";

export const TEST_SUFFIX = "-test";

type TestKind = `${DataTestType}${typeof TEST_SUFFIX}`;

// The name a test of `type` goes by (`card-test`), in a ref and as a CI check's kind.
export function testKind(type: DataTestType): TestKind {
  return `${type}${TEST_SUFFIX}`;
}

export const TEST_KINDS: readonly TestKind[] = DATA_TEST_TYPES.map(testKind);

export const REF_SEPARATOR = ":";

// The types whose list leaves out the tests of an archived entity unless asked; the transform test
// list takes no such filter.
export const ARCHIVABLE_TYPES: readonly DataTestType[] = ["card", "segment", "measure", "action"];

export function isArchivable(type: DataTestType): boolean {
  return ARCHIVABLE_TYPES.includes(type);
}

// The entity a test checks (`card:12`), or one of its tests (`card-test:34`).
export interface DataTestRef {
  type: DataTestType;
  id: number;
}

export function testRefText(ref: DataTestRef): string {
  return `${testKind(ref.type)}${REF_SEPARATOR}${ref.id}`;
}

export function entityRefText(ref: DataTestRef): string {
  return `${ref.type}${REF_SEPARATOR}${ref.id}`;
}

const { transform, card, segment, measure, action } = DATA_TEST_SCHEMAS;
export const AnyTest = z.union([transform, card, segment, measure, action]);
export type AnyTest = z.infer<typeof AnyTest>;

// Every test type needs `transformTests`, so a server without it can test nothing, and listing its
// tests fails with that refusal.
const DATA_TESTING_FEATURE: FeatureName = "transformTests";

// Why a server holds no test of a type other than transform: it is too old for the type, its build
// has no route for it yet, or its license (OSS 66, or EE without `transforms-testing`) does not grant
// it. A server lacking that license for transform tests too says so when transforms are listed.
const UNSUPPORTED_TYPE_REASONS: ReadonlySet<RequirementReason> = new Set([
  "version-too-old",
  "route-missing",
  "missing-token-feature",
]);

// Whether `error`, from listing the tests of `type`, says the server holds no test of that type.
export function isUnsupportedTestType(type: DataTestType, error: unknown): boolean {
  if (type === "transform") {
    return false;
  }
  if (error instanceof CapabilityError) {
    const { feature, reason } = error.developerDetail;
    return feature !== DATA_TESTING_FEATURE && UNSUPPORTED_TYPE_REASONS.has(reason);
  }
  return error instanceof HttpError && error.kind === "route-missing";
}
