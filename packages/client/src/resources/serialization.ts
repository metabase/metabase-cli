import { SerializationEntityFilePatterns, SerializationLintReport } from "../domain/serialization";
import { HttpError, UNPROCESSABLE_CONTENT_STATUS } from "../http/errors";
import { NODE_HEADERS_TIMEOUT_MS, type RequestOptions, type Transport } from "../http/transport";
import { explainer } from "../version/refusal";
import { methodRequirements } from "../version/requirements";

import { fetchOptionalParsed } from "./optional-parsed";
import { isUnknownSettingError } from "./setting";

const SERIALIZATION_PATH = "/api/ee/serialization";
const ENTITY_FILES_SETTING_PATH = "/api/setting/serialization-entity-files";
const ARCHIVE_CONTENT_TYPE = "application/gzip";
const ARCHIVE_FILENAME = "archive.tgz";
// Metabase answers once it is done with the whole archive, which on a large repository outlasts a
// request's default deadline, and sends nothing until then. Node fails a request whose headers take
// longer than its limit, and a resent request would start over, so the deadline ends just before
// that limit, as a timeout rather than a network failure.
const ARCHIVE_HEADERS_BUFFER_MS = 10_000;
export const ARCHIVE_DEADLINE_MS = NODE_HEADERS_TIMEOUT_MS - ARCHIVE_HEADERS_BUFFER_MS;

/** The `.tar.gz` Metabase answers a normalize with. */
export interface NormalizedArchive {
  status: "normalized";
  archive: Uint8Array;
}

/** Metabase's reason for refusing an archive to normalize, which names the file at fault. */
export interface NormalizeRefusal {
  status: "refused";
  reason: string;
}

export type SerializationNormalizeAnswer = NormalizedArchive | NormalizeRefusal;

/** The multipart body that uploads a `.tgz` archive of serialized content as its `file`. */
export function buildArchiveFormData(archive: Uint8Array): FormData {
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
      timeoutMs: options.timeoutMs ?? ARCHIVE_DEADLINE_MS,
      method: "POST",
      // Neither lint nor normalize changes anything on the server.
      readOnly: true,
      body: buildArchiveFormData(archive),
    });
  }

  /**
   * A `.tar.gz` of the files of a `.tgz` archive of serialized content, each entity file as an
   * export writes it: decoded by its model's schema, which drops the keys the schema does not
   * declare and normalizes queries, and without the values an export leaves out. Every other file
   * comes back unchanged, and the answer's entries sit under one top-level directory. Nothing of
   * the archive stays on the instance. When an entity file does not read or does not match its
   * model's schema, the whole archive is refused with the reason. Superusers only.
   */
  async function normalize(
    archive: Uint8Array,
    options: RequestOptions = {},
  ): Promise<SerializationNormalizeAnswer> {
    try {
      const response = await transport.requestRaw(`${SERIALIZATION_PATH}/normalize`, {
        ...options,
        timeoutMs: options.timeoutMs ?? ARCHIVE_DEADLINE_MS,
        method: "POST",
        readOnly: true,
        body: buildArchiveFormData(archive),
        expectContentType: "binary",
      });
      return { status: "normalized", archive: new Uint8Array(await response.arrayBuffer()) };
    } catch (error) {
      if (error instanceof HttpError && error.status === UNPROCESSABLE_CONTENT_STATUS) {
        return { status: "refused", reason: error.message };
      }
      throw error;
    }
  }

  /**
   * The glob patterns, from the root of a repository, of the files serialization reads as entity
   * files: a path, `/`-separated, names one when it matches a pattern. `null` when the server does
   * not report them, as one older than the setting. Superusers only.
   */
  async function entityFilePatterns(
    options: RequestOptions = {},
  ): Promise<SerializationEntityFilePatterns | null> {
    try {
      return await fetchOptionalParsed(
        transport,
        ENTITY_FILES_SETTING_PATH,
        SerializationEntityFilePatterns,
        options,
      );
    } catch (error) {
      if (isUnknownSettingError(error)) {
        return null;
      }
      // A server without the setting answers a 500 whose message it can hide, so a failed read on one
      // without serialization lint is refused as the feature it lacks.
      await transport.requireFeatures(
        methodRequirements("serialization.entityFilePatterns"),
        options,
      );
      throw error;
    }
  }

  /**
   * Deserialize a Metabase instance from a `.tgz` archive of serialized content, with an export's
   * top-level directories at its root: each entity it holds is created or overwritten. Answers the
   * log of the import. Superusers only.
   */
  async function importArchive(archive: Uint8Array, options: RequestOptions = {}): Promise<string> {
    const response = await transport.requestText(`${SERIALIZATION_PATH}/import`, {
      ...options,
      timeoutMs: options.timeoutMs ?? ARCHIVE_DEADLINE_MS,
      method: "POST",
      body: buildArchiveFormData(archive),
      expectContentType: "text",
    });
    return response.text;
  }

  return {
    lint: explain("lint", lint),
    normalize: explain("normalize", normalize),
    entityFilePatterns: explain("entityFilePatterns", entityFilePatterns),
    import: explain("import", importArchive),
  };
}
