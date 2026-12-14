import { SerializationLintReport, SerializationNormalizeReport } from "../domain/serialization";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

const SERIALIZATION_PATH = "/api/ee/serialization";
const ARCHIVE_CONTENT_TYPE = "application/gzip";
const ARCHIVE_FILENAME = "archive.tgz";

function buildArchiveFormData(archive: Uint8Array): FormData {
  const form = new FormData();
  form.append("file", new Blob([archive], { type: ARCHIVE_CONTENT_TYPE }), ARCHIVE_FILENAME);
  return form;
}

export function serializationResource(transport: Transport) {
  const { explain } = explainer(transport, "serialization");

  /**
   * Lint report of a `.tgz` archive of serialized content, with an export's top-level directories
   * at its root, without importing it. Each entry of `results` is the error of one entity file:
   * one that does not read as an entity, or whose entity does not match its model's schema.
   * Whether what an entity refers to exists is not checked. Superusers only.
   */
  async function lint(
    archive: Uint8Array,
    options: RequestOptions = {},
  ): Promise<SerializationLintReport> {
    return transport.requestParsed(SerializationLintReport, `${SERIALIZATION_PATH}/lint`, {
      ...options,
      method: "POST",
      body: buildArchiveFormData(archive),
    });
  }

  /**
   * The lint report of a `.tgz` archive of serialized content, with the files an export writes for
   * its entities; nothing of the archive stays on the instance. When the lint finds errors,
   * `files` is empty. Otherwise `results` holds one error per entity that fails to load, and
   * `files` the files of the others. Superusers only.
   */
  async function normalize(
    archive: Uint8Array,
    options: RequestOptions = {},
  ): Promise<SerializationNormalizeReport> {
    return transport.requestParsed(
      SerializationNormalizeReport,
      `${SERIALIZATION_PATH}/normalize`,
      { ...options, method: "POST", body: buildArchiveFormData(archive) },
    );
  }

  return {
    lint: explain("lint", lint),
    normalize: explain("normalize", normalize),
  };
}
