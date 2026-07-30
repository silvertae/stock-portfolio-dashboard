import { HEALTH_RESPONSE } from "@stock-portfolio/shared";
import { describe, expect, it } from "vitest";

import { app } from "./app.js";

describe("GET /healthz", () => {
  it("returns the stable health contract", async () => {
    const response = await app.request("/healthz");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(HEALTH_RESPONSE);
  });
});
