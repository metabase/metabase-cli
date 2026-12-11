import { describe, expect, it } from "vitest";

import { connectionOf } from "./connection";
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

  it("defaults the port and leaves SSL off without sslmode", () => {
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
          ssl: false,
        },
      },
      secrets: ["postgres://wh:secret@[::1]/warehouse", "secret"],
    });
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
