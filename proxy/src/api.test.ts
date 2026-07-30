import { describe, expect, it, vi } from "vitest";

import { createApp, type ApiDependencies } from "./app.js";
import { TossUpstreamError } from "./toss/index.js";

const stockResponse = {
  result: [
    {
      currency: "USD",
      englishName: "Apple Inc.",
      market: "NASDAQ",
      name: "Apple",
      securityType: "STOCK",
      sharesOutstanding: "15000000000",
      status: "ACTIVE",
      symbol: "AAPL",
    },
  ],
};

const priceResponse = {
  result: [
    {
      currency: "USD",
      lastPrice: "210.25",
      symbol: "AAPL",
      timestamp: "2026-07-30T12:00:00Z",
    },
  ],
};

const exchangeRateResponse = {
  result: {
    baseCurrency: "USD",
    basisPoint: "0.01",
    midRate: "1380.50",
    quoteCurrency: "KRW",
    rate: "1381.00",
    rateChangeType: "RISE",
    validFrom: "2026-07-30T00:00:00Z",
    validUntil: "2026-07-31T00:00:00Z",
  },
};

function createDependencies(data: unknown = stockResponse): ApiDependencies & {
  tokenVerifier: {
    verifyIdToken: ReturnType<typeof vi.fn>;
  };
  tossClient: {
    request: ReturnType<typeof vi.fn>;
  };
} {
  return {
    allowedOrigins: ["http://localhost:5173", "https://portfolio.example.com"],
    ownerUid: "owner-uid",
    tokenVerifier: {
      verifyIdToken: vi.fn(async () => ({
        emailVerified: true,
        uid: "owner-uid",
      })),
    },
    tossClient: {
      request: vi.fn(async () => ({ data })),
    },
  };
}

function authorizedRequest(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer valid-token");

  return new Request(`http://localhost${path}`, {
    ...init,
    headers,
  });
}

describe("proxy API authentication", () => {
  it("keeps the health check public", async () => {
    const dependencies = createDependencies();
    const response = await createApp(dependencies).request("/healthz");

    expect(response.status).toBe(200);
    expect(dependencies.tokenVerifier.verifyIdToken).not.toHaveBeenCalled();
  });

  it("rejects a missing token before calling Firebase or Toss", async () => {
    const dependencies = createDependencies();
    const response = await createApp(dependencies).request(
      "/api/stocks?symbols=AAPL",
    );

    expect(response.status).toBe(401);
    expect(dependencies.tokenVerifier.verifyIdToken).not.toHaveBeenCalled();
    expect(dependencies.tossClient.request).not.toHaveBeenCalled();
  });

  it("rejects a forged token with 401", async () => {
    const dependencies = createDependencies();
    dependencies.tokenVerifier.verifyIdToken.mockRejectedValue(
      new Error("invalid token"),
    );

    const response = await createApp(dependencies).request(
      authorizedRequest("/api/stocks?symbols=AAPL"),
    );

    expect(response.status).toBe(401);
    expect(dependencies.tossClient.request).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an unverified email",
      { emailVerified: false, uid: "owner-uid" },
      "email-not-verified",
    ],
    [
      "another Firebase user",
      { emailVerified: true, uid: "other-uid" },
      "forbidden",
    ],
  ])("rejects %s with 403", async (_name, verifiedToken, code) => {
    const dependencies = createDependencies();
    dependencies.tokenVerifier.verifyIdToken.mockResolvedValue(verifiedToken);

    const response = await createApp(dependencies).request(
      authorizedRequest("/api/stocks?symbols=AAPL"),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code },
    });
    expect(dependencies.tossClient.request).not.toHaveBeenCalled();
  });
});

describe("explicit proxy API routes", () => {
  it("normalizes and deduplicates symbols before the stocks request", async () => {
    const dependencies = createDependencies();
    const response = await createApp(dependencies).request(
      authorizedRequest("/api/stocks?symbols=aapl,AAPL,005930"),
    );

    expect(response.status).toBe(200);
    expect(dependencies.tossClient.request).toHaveBeenCalledOnce();
    expect(dependencies.tossClient.request).toHaveBeenCalledWith(
      "/api/v1/stocks",
      {
        group: "STOCK",
        method: "GET",
        query: { symbols: "AAPL,005930" },
      },
    );
  });

  it.each([
    "/api/stocks?symbols=AAPL%20",
    "/api/stocks?symbols=AAPL&unexpected=true",
    `/api/stocks?symbols=${Array.from({ length: 201 }, (_, index) => `S${index}`).join(",")}`,
    "/api/exchange-rate?baseCurrency=EUR&quoteCurrency=KRW",
  ])("returns 400 without an upstream call for %s", async (path) => {
    const dependencies = createDependencies();
    const response = await createApp(dependencies).request(
      authorizedRequest(path),
    );

    expect(response.status).toBe(400);
    expect(dependencies.tossClient.request).not.toHaveBeenCalled();
  });

  it.each(["/api/orders", "/api/conditional-orders", "/api/anything"])(
    "keeps the undefined route %s local",
    async (path) => {
      const dependencies = createDependencies();
      const response = await createApp(dependencies).request(
        authorizedRequest(path),
      );

      expect(response.status).toBe(404);
      expect(dependencies.tossClient.request).not.toHaveBeenCalled();
    },
  );

  it("serves a cache hit without another Toss request", async () => {
    const dependencies = createDependencies(priceResponse);
    const app = createApp(dependencies);
    const path = "/api/prices?symbols=aapl,AAPL";

    const firstResponse = await app.request(authorizedRequest(path));
    const secondResponse = await app.request(authorizedRequest(path));

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(dependencies.tossClient.request).toHaveBeenCalledOnce();
    expect(dependencies.tossClient.request).toHaveBeenCalledWith(
      "/api/v1/prices",
      {
        group: "MARKET_DATA",
        method: "GET",
        query: { symbols: "AAPL" },
      },
    );
  });

  it("forwards only the validated exchange-rate query", async () => {
    const dependencies = createDependencies(exchangeRateResponse);
    const response = await createApp(dependencies).request(
      authorizedRequest(
        "/api/exchange-rate?baseCurrency=USD&quoteCurrency=KRW",
      ),
    );

    expect(response.status).toBe(200);
    expect(dependencies.tossClient.request).toHaveBeenCalledWith(
      "/api/v1/exchange-rate",
      {
        group: "MARKET_INFO",
        method: "GET",
        query: {
          baseCurrency: "USD",
          dateTime: undefined,
          quoteCurrency: "KRW",
        },
      },
    );
  });

  it("maps an invalid upstream DTO to a stable 502 envelope", async () => {
    const dependencies = createDependencies({
      result: [{ symbol: "AAPL" }],
    });
    const response = await createApp(dependencies).request(
      authorizedRequest("/api/stocks?symbols=AAPL"),
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: "invalid-upstream-response",
        message: "The market data provider returned an invalid response.",
      },
    });
  });

  it("maps a Toss rate limit without exposing its upstream body", async () => {
    const dependencies = createDependencies();
    dependencies.tossClient.request.mockRejectedValue(
      new TossUpstreamError(
        "secret upstream details",
        429,
        "RATE_LIMIT",
        "toss-request-id",
        undefined,
        undefined,
        { internal: "do not expose" },
      ),
    );

    const response = await createApp(dependencies).request(
      authorizedRequest("/api/stocks?symbols=AAPL"),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "upstream-rate-limited",
        message: "The market data provider is temporarily busy.",
        requestId: "toss-request-id",
      },
    });
  });
});

describe("proxy API CORS", () => {
  it("sets the origin header only for an exact allowed origin", async () => {
    const dependencies = createDependencies();
    const app = createApp(dependencies);
    const allowedResponse = await app.request(
      authorizedRequest("/api/stocks?symbols=AAPL", {
        headers: { Origin: "https://portfolio.example.com" },
      }),
    );
    const disallowedResponse = await app.request(
      authorizedRequest("/api/stocks?symbols=AAPL", {
        headers: { Origin: "https://evil.example.com" },
      }),
    );

    expect(allowedResponse.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://portfolio.example.com",
    );
    expect(
      disallowedResponse.headers.get("Access-Control-Allow-Origin"),
    ).toBeNull();
  });

  it("answers an allowed preflight without invoking authentication", async () => {
    const dependencies = createDependencies();
    const response = await createApp(dependencies).request("/api/stocks", {
      headers: {
        "Access-Control-Request-Method": "GET",
        Origin: "http://localhost:5173",
      },
      method: "OPTIONS",
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:5173",
    );
    expect(dependencies.tokenVerifier.verifyIdToken).not.toHaveBeenCalled();
  });
});
