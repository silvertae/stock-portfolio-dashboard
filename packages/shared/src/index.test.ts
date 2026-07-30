import { describe, expect, it } from "vitest";

import { APP_NAME, HEALTH_RESPONSE } from "./index.js";

describe("shared contract", () => {
  it("exports stable application metadata", () => {
    expect(APP_NAME).toBe("Stock Portfolio");
    expect(HEALTH_RESPONSE).toEqual({
      service: "stock-portfolio-proxy",
      status: "ok",
    });
  });
});
