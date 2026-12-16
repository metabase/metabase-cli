import { DATA_TEST_TYPES, DataTestType } from "@metabase/client/domain/data-test";
import { DependencyType } from "@metabase/client/domain/dependency";
import { ConfigError } from "@metabase/client/errors";

import { type DataTestRef, REF_SEPARATOR, TEST_SUFFIX } from "../core/data-test";
import type { CoverageRoot } from "../core/test-coverage";
import { ROOT_REF_FORM } from "./test/ref-forms";
import { CodedConfigError } from "../runtime/coded-config-error";
import { choiceArg } from "../runtime/citty";
import { parseEnumFlag } from "./parse-enum";
import { parseId } from "./parse-id";

const ID_FLAG = "--id";

const TYPE_LIST = DATA_TEST_TYPES.join(", ");

// A coverage report starts from an entity, never from a test, though the graph takes tests too.
const ROOT_TYPE_LIST = DependencyType.options
  .filter((type) => !type.endsWith(TEST_SUFFIX))
  .join(", ");

interface SplitRef {
  name: string;
  id: number;
}

function splitRef(value: string, expected: string): SplitRef {
  const separator = value.lastIndexOf(REF_SEPARATOR);
  if (separator === -1) {
    throw new ConfigError(`invalid ${ID_FLAG}: "${value}" (expected ${expected})`);
  }
  const id = parseId(value.slice(separator + 1), ID_FLAG);
  return { name: value.slice(0, separator), id };
}

function testType(name: string, value: string, expected: string): DataTestType {
  const parsed = DataTestType.safeParse(name);
  if (!parsed.success) {
    throw new ConfigError(
      `invalid ${ID_FLAG}: "${value}" (expected ${expected}, where <type> is one of: ${TYPE_LIST})`,
    );
  }
  return parsed.data;
}

const ENTITY_FORM = "<type>:<id>, such as card:12";
const TEST_FORM = "<type>-test:<id>, such as card-test:34";

export function parseEntityRef(value: string): DataTestRef {
  const { name, id } = splitRef(value, ENTITY_FORM);
  if (name.endsWith(TEST_SUFFIX)) {
    throw new ConfigError(
      `invalid ${ID_FLAG}: "${value}" names a test; this command takes the entity under test, ${ENTITY_FORM}`,
    );
  }
  return { type: testType(name, value, ENTITY_FORM), id };
}

export function parseTestRef(value: string): DataTestRef {
  const { name, id } = splitRef(value, TEST_FORM);
  if (!name.endsWith(TEST_SUFFIX)) {
    throw new ConfigError(
      `invalid ${ID_FLAG}: "${value}" names an entity; this command takes a test, ${TEST_FORM}`,
    );
  }
  return { type: testType(name.slice(0, -TEST_SUFFIX.length), value, TEST_FORM), id };
}

export function parseRootRef(value: string): CoverageRoot {
  const { name, id } = splitRef(value, ROOT_REF_FORM);
  if (name.endsWith(TEST_SUFFIX)) {
    throw new ConfigError(
      `invalid ${ID_FLAG}: "${value}" names a test; this command takes an entity, ${ROOT_REF_FORM}`,
    );
  }
  const type = DependencyType.safeParse(name);
  if (!type.success) {
    throw new ConfigError(
      `invalid ${ID_FLAG}: "${value}" (expected ${ROOT_REF_FORM}, where <type> is one of: ${ROOT_TYPE_LIST})`,
    );
  }
  return { type: type.data, id };
}

const typeChoices = choiceArg({ type: "string" }, DATA_TEST_TYPES);

// `--type` takes the same values on every command, each under its own description.
export function typeFlag(description: string) {
  return { ...typeChoices, description };
}

export function parseTypeFlag(
  type: string | undefined,
  id: string | undefined,
  ref: DataTestRef | null,
): DataTestType | null {
  const onlyType = type === undefined ? null : parseEnumFlag(type, typeChoices, "--type");
  if (ref !== null && onlyType !== null && ref.type !== onlyType) {
    throw new CodedConfigError(
      "usage.conflicting-flags",
      `--id ${id} is not of type ${onlyType}; drop --type or --id`,
    );
  }
  return onlyType;
}
