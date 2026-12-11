import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { connectionOf } from "./connection";
import { redactorFor } from "./redact";
import { StageError } from "./stage";

const SOURCE = "env:WAREHOUSE_URL";

function failure(url: string): string {
  try {
    connectionOf("Warehouse", url, SOURCE);
  } catch (error) {
    if (error instanceof StageError && error.stage === "check") {
      return error.message;
    }
    throw error;
  }
  throw new Error("the URL was accepted");
}

// A text that holds a URL and its password in both forms, as an error message might.
function frame(url: string, encoded: string, password: string): string {
  return `url ${url} encoded ${encoded} decoded ${password}`;
}

describe("connectionOf", () => {
  it("turns a postgres URL into Metabase's connection details, sslmode into its SSL settings", () => {
    const url =
      "postgresql://wh%40corp:p%40ss%2Fw0rd@db.example.com:6543/sales%20db?sslmode=verify-full&connectTimeout=5";

    expect(connectionOf("Warehouse", url, SOURCE)).toEqual({
      input: {
        name: "Warehouse",
        engine: "postgres",
        details: {
          host: "db.example.com",
          port: 6543,
          dbname: "sales db",
          user: "wh@corp",
          password: "p@ss/w0rd",
          ssl: true,
          "ssl-mode": "verify-full",
          "additional-options": "connectTimeout=5",
        },
      },
      secrets: [url, "p@ss/w0rd", "p%40ss%2Fw0rd"],
    });
  });

  it("defaults the port, and prefers SSL without sslmode, as libpq does", () => {
    expect(connectionOf("Warehouse", "postgres://wh:secret@[::1]/warehouse", SOURCE)).toEqual({
      input: {
        name: "Warehouse",
        engine: "postgres",
        details: {
          host: "::1",
          port: 5432,
          dbname: "warehouse",
          user: "wh",
          password: "secret",
          ssl: true,
          "ssl-mode": "prefer",
        },
      },
      secrets: ["postgres://wh:secret@[::1]/warehouse", "secret"],
    });
  });

  it("turns SSL off only when the URL says sslmode=disable", () => {
    expect(
      connectionOf("Warehouse", "postgres://wh:secret@h/warehouse?sslmode=disable", SOURCE).input
        .details,
    ).toEqual({
      host: "h",
      port: 5432,
      dbname: "warehouse",
      user: "wh",
      password: "secret",
      ssl: false,
    });
  });

  it("masks a password the query carries, as decoded and as the driver's options encode it", () => {
    const url = "postgres://wh@h/warehouse?password=p%26ss%20word&sslpassword=key-pass";

    expect(connectionOf("Warehouse", url, SOURCE)).toEqual({
      input: {
        name: "Warehouse",
        engine: "postgres",
        details: {
          host: "h",
          port: 5432,
          dbname: "warehouse",
          user: "wh",
          password: "",
          ssl: true,
          "ssl-mode": "prefer",
          "additional-options": "password=p%26ss+word&sslpassword=key-pass",
        },
      },
      secrets: [url, "p&ss word", "p%26ss+word", "key-pass"],
    });
  });

  it("reads back any user and password, and masks the URL and the password, encoded and decoded", () => {
    // A password the masked frame holds anyway, as `redacted` would be, proves nothing.
    const masks = frame("<redacted>", "<redacted>", "<redacted>");
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        fc
          .string({ unit: "grapheme", minLength: 8 })
          .filter((password) => !masks.includes(password)),
        (user, password) => {
          const encoded = encodeURIComponent(password);
          const url = `postgres://${encodeURIComponent(user)}:${encoded}@h/db`;
          const { input, secrets } = connectionOf("Warehouse", url, SOURCE);
          const masked = redactorFor(secrets)(frame(url, encoded, password));
          return (
            input.details["user"] === user &&
            input.details["password"] === password &&
            !masked.includes(url) &&
            !masked.includes(encoded) &&
            !masked.includes(password)
          );
        },
      ),
    );
  });

  it.each([
    ["canary-password", "env:WAREHOUSE_URL does not hold a URL"],
    ["mysql://u:canary-password@h/db", "env:WAREHOUSE_URL does not hold a postgres:// URL"],
    ["canary-password:x", "env:WAREHOUSE_URL does not hold a postgres:// URL"],
    [
      "postgres://u:canary-password@h/",
      "env:WAREHOUSE_URL holds a URL naming no host or no database",
    ],
    [
      "postgres://u:canary-password%zz@h/db",
      "env:WAREHOUSE_URL holds a URL with a malformed %-escape",
    ],
  ])("refuses %j without quoting any of it", (url, message) => {
    expect(failure(url)).toBe(message);
  });
});
