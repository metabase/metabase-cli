import type { DatabaseCreateInput } from "@metabase/client";

import { StageError } from "./stage";

const POSTGRES = "postgres";
const SCHEMES: ReadonlySet<string> = new Set(["postgres:", "postgresql:"]);
const DEFAULT_PORT = 5432;
const SSL_MODE = "sslmode";
const SSL_DISABLED = "disable";
// libpq's own default: TLS when the server offers it. Metabase's default, SSL off, sends
// `sslmode=disable`, which would put the password on the wire in the clear.
const SSL_DEFAULT = "prefer";
// Query parameters that carry a secret of their own, which the driver also reads.
const SECRET_PARAMS = ["password", "sslpassword"] as const;
const IPV6_BRACKETS = /^\[(.*)\]$/;

// What `database.create` takes for one `--db`, and every form of its secrets the output must mask.
export interface Connection {
  input: DatabaseCreateInput;
  secrets: string[];
}

// A postgres connection URL, in Metabase's own connection details: `sslmode` (libpq's default when
// absent) becomes its SSL settings, and any other query parameter goes to the driver as is. No
// message quotes any part of the URL, which is a secret as a whole.
export function connectionOf(name: string, url: string, source: string): Connection {
  if (!URL.canParse(url)) {
    throw new StageError("check", `${source} does not hold a URL`);
  }
  const parsed = new URL(url);
  if (!SCHEMES.has(parsed.protocol)) {
    throw new StageError("check", `${source} does not hold a postgres:// URL`);
  }
  const host = parsed.hostname.replace(IPV6_BRACKETS, "$1");
  const dbname = decoded(parsed.pathname.slice(1), source);
  if (host === "" || dbname === "") {
    throw new StageError("check", `${source} holds a URL naming no host or no database`);
  }
  const password = decoded(parsed.password, source);
  const params = new URLSearchParams(parsed.search);
  const sslMode = params.get(SSL_MODE) ?? SSL_DEFAULT;
  params.delete(SSL_MODE);
  const ssl = sslMode === SSL_DISABLED ? { ssl: false } : { ssl: true, "ssl-mode": sslMode };
  const options = params.toString();
  // Each as it is decoded, and as it is encoded in the options the driver gets.
  const paramSecrets = SECRET_PARAMS.flatMap((param) => params.getAll(param)).flatMap((value) => [
    value,
    new URLSearchParams({ value }).toString().slice("value=".length),
  ]);
  return {
    input: {
      name,
      engine: POSTGRES,
      details: {
        host,
        port: parsed.port === "" ? DEFAULT_PORT : Number(parsed.port),
        dbname,
        user: decoded(parsed.username, source),
        password,
        ...ssl,
        ...(options === "" ? {} : { "additional-options": options }),
      },
    },
    secrets: [...new Set([url, password, parsed.password, ...paramSecrets])].filter(
      (secret) => secret !== "",
    ),
  };
}

function decoded(text: string, source: string): string {
  try {
    return decodeURIComponent(text);
  } catch (error) {
    // The URIError names no part of the text, and neither does this.
    throw new StageError("check", `${source} holds a URL with a malformed %-escape`, {
      cause: error,
    });
  }
}
