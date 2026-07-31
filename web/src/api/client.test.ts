import { describe, expect, it, vi } from "vitest";

import { createPortfolioApiClient } from "./client";
import type { PortfolioApiError } from "./client";

describe("Portfolio API client", () => {
  it("attaches the latest Firebase ID token to proxy requests", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ result: [] }), {
          headers: { "content-type": "application/json" },
        }),
    );
    const client = createPortfolioApiClient({
      baseUrl: "https://proxy.example.com",
      fetch,
      getIdToken: async () => "fresh-id-token",
      onAuthenticationExpired: vi.fn(),
    });

    await client.getStocks(["AAPL", "005930"]);

    expect(fetch).toHaveBeenCalledWith(
      "https://proxy.example.com/api/stocks?symbols=AAPL%2C005930",
      { headers: { Authorization: "Bearer fresh-id-token" } },
    );
  });

  it("turns a proxy 401 into an authentication-expired state", async () => {
    const onAuthenticationExpired = vi.fn();
    const client = createPortfolioApiClient({
      baseUrl: "https://proxy.example.com",
      fetch: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "unauthorized",
              message: "A valid Firebase ID token is required.",
              requestId: "request-123",
            },
          }),
          { status: 401 },
        ),
      getIdToken: async () => "expired-token",
      onAuthenticationExpired,
    });

    await expect(client.getPrices(["AAPL"])).rejects.toMatchObject({
      kind: "authentication-expired",
      requestId: "request-123",
    } satisfies Partial<PortfolioApiError>);
    expect(onAuthenticationExpired).toHaveBeenCalledOnce();
  });

  it("keeps upstream failures separate from authentication failures", async () => {
    const onAuthenticationExpired = vi.fn();
    const client = createPortfolioApiClient({
      baseUrl: "https://proxy.example.com",
      fetch: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "upstream-error",
              message: "The market data provider request failed.",
              requestId: "request-456",
            },
          }),
          { status: 502 },
        ),
      getIdToken: async () => "valid-token",
      onAuthenticationExpired,
    });

    await expect(client.getPrices(["AAPL"])).rejects.toMatchObject({
      kind: "upstream",
      requestId: "request-456",
    } satisfies Partial<PortfolioApiError>);
    expect(onAuthenticationExpired).not.toHaveBeenCalled();
  });
});
