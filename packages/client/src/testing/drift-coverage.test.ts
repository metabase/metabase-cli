import { describe, expect, it } from "vitest";

import { scanBodyMethods, type UnpairedBody } from "../../../../scripts/body-routes";
import * as barrel from "../index";
import type { MethodKey } from "../version/requirements";

const INPUT_SUFFIX = "Input";

// The drift check compares a body's top-level fields only, so an input nested in another goes
// unchecked field by field.
const UNSENT_INPUTS: Readonly<Record<string, string>> = {
  DashboardLayoutInput: "the CLI's dashboard create sends it through dashboard.update",
  DashcardPatchInput:
    "dashboard.updateDashcard merges it into one of the dashcards dashboard.update sends, unchecked",
  TipTapNodeInput: "nested in the document inputs, unchecked",
  TransformSourceTableEntryInput: "nested in the transform and Python test-run inputs, unchecked",
  DataTestInput: "nested in the data test inputs, unchecked",
};

interface UncheckedBody extends UnpairedBody {
  readonly reason: string;
}

const UNCHECKED_BODIES: readonly UncheckedBody[] = [
  { key: "card.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "card.query", bodyType: null, reason: "sends only the parameters of its params" },
  { key: "card.exportQuery", bodyType: null, reason: "a form-encoded body" },
  { key: "collection.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "contentTranslation.upload", bodyType: "CsvFile", reason: "a multipart upload" },
  { key: "dashboard.archive", bodyType: null, reason: "a fixed body" },
  {
    key: "dashboard.updateDashcard",
    bodyType: null,
    reason: "a dashcard patch merged into the dashcards update sends",
  },
  { key: "dataAction.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "dataTest.create", bodyType: null, reason: "the path and the entity's key vary by type" },
  { key: "dataTest.update", bodyType: "DataTestPatch<T>", reason: "the path varies by type" },
  { key: "dataTest.runAdhoc", bodyType: "Uint8Array", reason: "a multipart upload" },
  { key: "document.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "dataset.query", bodyType: "unknown", reason: "a query, checked against the MBQL schema" },
  { key: "dataset.native", bodyType: null, reason: "a query, checked against the MBQL schema" },
  { key: "dataset.exportQuery", bodyType: null, reason: "built from the export params" },
  { key: "dataset.externalQuery", bodyType: null, reason: "a query, under a single key" },
  { key: "dataset.instanceQuery", bodyType: null, reason: "an external query, under a single key" },
  {
    key: "dataset.queryMetadata",
    bodyType: "DatasetQuery",
    reason: "a query, checked against the MBQL schema",
  },
  {
    key: "field.setDataSensitivity",
    bodyType: "FieldSetDataSensitivityParams",
    reason: "one field of field.update's body",
  },
  { key: "gitSync.import", bodyType: null, reason: "built from the import params" },
  { key: "gitSync.export", bodyType: null, reason: "built from the export params" },
  { key: "gitSync.stash", bodyType: null, reason: "built from the stash params" },
  { key: "gitSync.createBranch", bodyType: null, reason: "built from the branch params" },
  {
    key: "gitSync.testConnection",
    bodyType: "SyncTestConnectionParams",
    reason: "the connection params",
  },
  { key: "gitSync.setCollectionSynced", bodyType: null, reason: "a settings update" },
  {
    key: "gitSync.updateSettings",
    bodyType: "SyncSettingsUpdateParams",
    reason: "a settings update",
  },
  { key: "measure.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "metric.query", bodyType: null, reason: "a metric definition" },
  { key: "metric.breakoutValues", bodyType: null, reason: "a metric definition" },
  { key: "notification.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "pulse.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "segment.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "serialization.lint", bodyType: "Uint8Array", reason: "a multipart upload" },
  { key: "serialization.normalize", bodyType: "Uint8Array", reason: "a multipart upload" },
  { key: "serialization.import", bodyType: "Uint8Array", reason: "a multipart upload" },
  { key: "setting.set", bodyType: null, reason: "a setting's value, whose shape the key decides" },
  { key: "snippet.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "table.appendCsv", bodyType: "CsvFile", reason: "a multipart upload" },
  { key: "table.replaceCsv", bodyType: "CsvFile", reason: "a multipart upload" },
  { key: "timeline.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "timelineEvent.archive", bodyType: null, reason: "a fixed body sent through update" },
  { key: "transform.runDag", bodyType: null, reason: "sends only the direction of its params" },
  { key: "transformJob.run", bodyType: null, reason: "sends only run_all of its params" },
  { key: "transformJob.setActive", bodyType: null, reason: "a single flag" },
  { key: "upload.createFromCsv", bodyType: "CsvFile", reason: "a multipart upload" },
];

function reasons(entries: readonly (readonly [string, string])[]): string {
  return entries.map(([name, reason]) => `${name}: ${reason}`).join("\n");
}

function unpairedEntry({ key, bodyType }: UncheckedBody): UnpairedBody {
  return { key, bodyType };
}

function keyOrder(left: UnpairedBody, right: UnpairedBody): number {
  return left.key.localeCompare(right.key);
}

const { paired, unpaired } = scanBodyMethods();

describe("the OpenAPI drift lane's coverage", () => {
  it("pairs every input schema on the client barrel with a method that sends it, but those no method sends on its own", () => {
    const sent = new Set(paired.map(({ inputName }) => inputName));
    const unsent = Object.keys(barrel)
      .filter((name) => name.endsWith(INPUT_SUFFIX) && !sent.has(name))
      .toSorted();

    expect(unsent, reasons(Object.entries(UNSENT_INPUTS))).toEqual(
      Object.keys(UNSENT_INPUTS).toSorted(),
    );
  });

  it("checks every method that sends a body, but those whose body no input schema describes", () => {
    const listed = reasons(UNCHECKED_BODIES.map(({ key, reason }) => [key, reason]));

    expect(unpaired.toSorted(keyOrder), listed).toEqual(
      UNCHECKED_BODIES.map(unpairedEntry).toSorted(keyOrder),
    );
  });

  it("checks the methods that send table selectors", () => {
    const selectorKeys: MethodKey[] = paired
      .filter(({ inputName }) => inputName === "TableSelectors")
      .map(({ key }) => key);

    expect(selectorKeys.toSorted()).toEqual([
      "library.unpublishTables",
      "table.bulkDiscardValues",
      "table.bulkRescanValues",
      "table.bulkSyncSchema",
    ]);
  });
});
