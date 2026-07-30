import { describe, expect, it } from "vitest";

import { readPort } from "./env.js";

describe("readPort", () => {
  it("uses the local default when PORT is absent", () => {
    expect(readPort(undefined)).toBe(8787);
  });

  it("rejects invalid ports", () => {
    expect(() => readPort("70000")).toThrow(
      "PORT must be an integer between 1 and 65535.",
    );
  });
});
