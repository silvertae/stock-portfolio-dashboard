import { afterEach, describe, expect, it, vi } from "vitest";

import { TossClient } from "./client.js";
import { TossUpstreamError } from "./errors.js";
import { TossRateLimiter } from "./rate-limiter.js";
import type { AccessTokenProvider } from "./token-provider.js";
import { TossTimeBudgetError, TossTimeoutError } from "./time.js";

function jsonResponse(
  body: unknown,
  status = 200,
  headers: HeadersInit = {},
): Response {
  return Response.json(body, { status, headers });
}

function tokenProvider(
  firstToken = "token-1",
  secondToken = "token-2",
): AccessTokenProvider & {
  getToken: ReturnType<typeof vi.fn>;
  invalidate: ReturnType<typeof vi.fn>;
} {
  return {
    getToken: vi
      .fn()
      .mockResolvedValueOnce(firstToken)
      .mockResolvedValue(secondToken),
    invalidate: vi.fn(),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("TossClient authorization recovery", () => {
  it("rejects a different origin before retrieving a token", async () => {
    const tokens = tokenProvider();
    const fetcher = vi.fn();
    const client = new TossClient({ fetch: fetcher, tokenProvider: tokens });

    await expect(
      client.request("https://example.com/steal", {
        group: "MARKET_DATA",
      }),
    ).rejects.toThrow(
      "Toss request URL must use the configured upstream origin.",
    );
    expect(tokens.getToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("invalidates the token and recovers from one 401", async () => {
    const tokens = tokenProvider();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              requestId: "envelope-request-1",
              code: "unauthorized",
              message: "Unauthorized",
            },
          },
          401,
          { "X-Request-Id": "header-request-1" },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ result: "ok" }));
    const client = new TossClient({ fetch: fetcher, tokenProvider: tokens });

    await expect(
      client.request("/api/v1/prices", {
        group: "MARKET_DATA",
      }),
    ).resolves.toMatchObject({
      data: { result: "ok" },
      status: 200,
    });

    expect(tokens.invalidate).toHaveBeenCalledWith("token-1");
    expect(tokens.getToken).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("Authorization"),
    ).toBe("Bearer token-2");
  });

  it("fails after a repeated 401 and preserves Toss request IDs", async () => {
    const tokens = tokenProvider();
    const unauthorized = () =>
      jsonResponse(
        {
          error: {
            requestId: "envelope-request-id",
            code: "invalid-token",
            message: "Invalid token",
            data: { reason: "expired" },
          },
        },
        401,
        { "X-Request-Id": "header-request-id" },
      );
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(unauthorized());
    const client = new TossClient({ fetch: fetcher, tokenProvider: tokens });

    const error = await client
      .request("/api/v1/prices", { group: "MARKET_DATA" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TossUpstreamError);
    expect(error).toMatchObject({
      status: 401,
      code: "invalid-token",
      requestId: "envelope-request-id",
      headerRequestId: "header-request-id",
      data: { reason: "expired" },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(tokens.invalidate).toHaveBeenCalledTimes(1);
  });
});

describe("TossClient retry policy", () => {
  it("honors Retry-After on 429 responses", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const logger = vi.fn();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              requestId: "request-1",
              code: "rate-limit-exceeded",
              message: "Slow down",
            },
          },
          429,
          { "Retry-After": "2" },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ result: "ok" }));
    const client = new TossClient({
      fetch: fetcher,
      logger,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/prices", {
      group: "MARKET_DATA",
    });

    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(logger).toHaveBeenCalledWith(
      expect.objectContaining({ delayMs: 2_000, status: 429 }),
    );
  });

  it("uses exponential backoff with deterministic jitter for 5xx", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse({}, 502))
      .mockResolvedValueOnce(jsonResponse({ result: "ok" }));
    const client = new TossClient({
      baseDelayMs: 100,
      fetch: fetcher,
      random: () => 0.5,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/prices", {
      group: "MARKET_DATA",
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(199);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("retries transient network failures only up to maxAttempts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetcher = vi.fn().mockRejectedValue(new TypeError("network down"));
    const client = new TossClient({
      baseDelayMs: 100,
      fetch: fetcher,
      random: () => 0.5,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/prices", {
      group: "MARKET_DATA",
    });
    const rejection = expect(pending).rejects.toThrow("network down");

    await vi.advanceTimersByTimeAsync(300);
    await rejection;
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("does not retry non-idempotent requests", async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse({}, 503));
    const client = new TossClient({
      fetch: fetcher,
      tokenProvider: tokenProvider(),
    });

    await expect(
      client.request("/api/v1/orders", {
        body: JSON.stringify({ symbol: "AAPL" }),
        group: "ACCOUNT",
        method: "POST",
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("stops when Retry-After exceeds the total time budget", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({}, 429, {
        "Retry-After": "2",
      }),
    );
    const client = new TossClient({
      fetch: fetcher,
      timeBudgetMs: 1_000,
      tokenProvider: tokenProvider(),
    });

    await expect(
      client.request("/api/v1/prices", { group: "MARKET_DATA" }),
    ).rejects.toBeInstanceOf(TossTimeBudgetError);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("applies the total time budget while waiting for a rate-limit token", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const limiter = new TossRateLimiter();
    limiter.observe(
      "MARKET_INFO",
      new Headers({
        "X-RateLimit-Limit": "3",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": "2",
      }),
    );
    const fetcher = vi.fn();
    const client = new TossClient({
      fetch: fetcher,
      limiter,
      timeBudgetMs: 1_000,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/exchange-rate", {
      group: "MARKET_INFO",
    });
    const rejection =
      expect(pending).rejects.toBeInstanceOf(TossTimeBudgetError);

    await vi.advanceTimersByTimeAsync(1_000);
    await rejection;
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("TossClient cancellation", () => {
  it("aborts an upstream fetch at the request timeout", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetcher = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    const client = new TossClient({
      fetch: fetcher,
      maxAttempts: 1,
      requestTimeoutMs: 50,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/prices", {
      group: "MARKET_DATA",
    });
    const rejection = expect(pending).rejects.toBeInstanceOf(TossTimeoutError);

    await vi.advanceTimersByTimeAsync(50);
    await rejection;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("propagates a caller AbortSignal without retrying", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    const client = new TossClient({
      fetch: fetcher,
      tokenProvider: tokenProvider(),
    });

    const pending = client.request("/api/v1/prices", {
      group: "MARKET_DATA",
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
    controller.abort(new DOMException("Cancelled", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
