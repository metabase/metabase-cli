import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { SetupInput } from "../domain/setup";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import { captureFetch, jsonResponse, TEST_USER_AGENT, thrownBy } from "../testing/fetch-capture";

// Setup runs before any credential exists, so the wizard's own token is the only thing that
// authorizes it and the transport still sends the profile's (here absent) API key header.
const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const SETUP_INPUT: SetupInput = {
  token: "3f2b9a1c-0000-4000-8000-abcdefabcdef",
  user: {
    first_name: "Ada",
    last_name: "Lovelace",
    email: "admin@example.com",
    password: "correct horse battery staple",
  },
  prefs: { site_name: "Acme Analytics", site_locale: "en" },
};

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

function clientOver(responses: Array<Response>) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { mb, capture };
}

describe("setup resource wire requests", () => {
  it("posts the wizard body verbatim", async () => {
    const { mb, capture } = clientOver([jsonResponse({ id: "session-id" })]);

    await mb.setup.create(SETUP_INPUT);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/setup",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(SETUP_INPUT),
      },
    ]);
  });

  it("returns the parsed setup result", async () => {
    const { mb } = clientOver([jsonResponse({ id: "session-id" })]);

    expect(await mb.setup.create(SETUP_INPUT)).toEqual({ id: "session-id" });
  });

  it("masks the password and the setup token where the server's error repeats them", async () => {
    const { mb } = clientOver([
      jsonResponse(
        {
          message: `Token ${SETUP_INPUT.token} refused for ${SETUP_INPUT.user.password}`,
          errors: { password: `${SETUP_INPUT.user.password} is too common` },
        },
        400,
      ),
    ]);

    const error = await thrownBy(() => mb.setup.create(SETUP_INPUT));

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.message, error.fieldErrors, error.developerDetail.body]).toEqual([
      "Token [REDACTED] refused for [REDACTED]",
      { password: "[REDACTED] is too common" },
      '{"message":"Token [REDACTED] refused for [REDACTED]","errors":{"password":"[REDACTED] is too common"}}',
    ]);
  });

  // Metabase 65 quotes the refused password in `specific-errors`, escaped as a string.
  it("masks a password holding a quote where the server's error quotes it", async () => {
    const input: SetupInput = { ...SETUP_INPUT, user: { ...SETUP_INPUT.user, password: 'my"pw' } };
    const { mb } = clientOver([
      jsonResponse(
        {
          errors: { user: { password: "password is too common." } },
          "specific-errors": {
            user: {
              password: [String.raw`valid password that is not too common, received: "my\"pw"`],
            },
          },
        },
        400,
      ),
    ]);

    const error = await thrownBy(() => mb.setup.create(input));

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.message, error.specificFieldErrors, error.developerDetail.body]).toEqual([
      'user.password: valid password that is not too common, received: "[REDACTED]"',
      { "user.password": 'valid password that is not too common, received: "[REDACTED]"' },
      String.raw`{"errors":{"user":{"password":"password is too common."}},"specific-errors":{"user":{"password":["valid password that is not too common, received: \"[REDACTED]\""]}}}`,
    ]);
  });
});
