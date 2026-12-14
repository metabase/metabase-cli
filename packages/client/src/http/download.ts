import { throwIfAborted } from "../signal";

import { HttpError } from "./errors";
import { buildNetworkError } from "./network-error";

const METHOD = "GET";

export interface DownloadOptions {
  signal: AbortSignal;
}

/**
 * Opens a download of `url`, a file served outside any Metabase API, such as a Metabase release jar,
 * and answers its body as it arrives. A server that does not answer is a `NetworkError`, and one
 * that answers other than 2xx an `HttpError`. Redirects are followed.
 */
export async function openDownload(
  url: string,
  options: DownloadOptions,
): Promise<ReadableStream<Uint8Array>> {
  let response: Response;
  try {
    response = await fetch(url, { signal: options.signal });
  } catch (error) {
    throwIfAborted(options.signal);
    throw buildNetworkError(error, METHOD, url);
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    const answer = new HttpError({
      status: response.status,
      statusText: response.statusText,
      method: METHOD,
      url,
      responseHeaders: response.headers,
      rawBody: null,
    });
    // `HttpError` words a status as a Metabase endpoint's answer, and a download is no endpoint.
    throw new HttpError(
      answer,
      `the download answered ${String(response.status)} ${response.statusText}`,
    );
  }
  return response.body;
}
