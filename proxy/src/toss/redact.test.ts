import { describe, expect, it } from "vitest";

import { redactForLog } from "./redact.js";

describe("redactForLog", () => {
  it("masks secrets, tokens, and authorization headers recursively", () => {
    expect(
      redactForLog(
        {
          Authorization: "Bearer access-token",
          client_secret: "client-secret",
          nested: {
            accessToken: "access-token",
            message:
              "Authorization: Bearer access-token client_secret=client-secret",
          },
        },
        ["client-secret", "access-token"],
      ),
    ).toEqual({
      Authorization: "[REDACTED]",
      client_secret: "[REDACTED]",
      nested: {
        accessToken: "[REDACTED]",
        message: "Authorization: Bearer [REDACTED] client_secret=[REDACTED]",
      },
    });
  });
});
