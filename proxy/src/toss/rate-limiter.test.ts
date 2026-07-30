import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultRateLimits, TossRateLimiter } from "./rate-limiter.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("TossRateLimiter", () => {
  it("waits for the configured group bucket to refill", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const limiter = new TossRateLimiter({
      ...defaultRateLimits,
      MARKET_DATA: 2,
    });

    await limiter.acquire("MARKET_DATA");
    await limiter.acquire("MARKET_DATA");

    let acquired = false;
    const pending = limiter.acquire("MARKET_DATA").then(() => {
      acquired = true;
    });

    await vi.advanceTimersByTimeAsync(499);
    expect(acquired).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(acquired).toBe(true);
  });

  it("observes upstream limit, remaining, and reset headers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const limiter = new TossRateLimiter();
    limiter.observe(
      "MARKET_INFO",
      new Headers({
        "X-RateLimit-Limit": "7",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": "1",
      }),
    );

    expect(limiter.snapshot("MARKET_INFO")).toMatchObject({
      capacity: 7,
      tokens: 0,
      blockedUntil: 1_000,
    });

    const pending = limiter.acquire("MARKET_INFO");
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toBeUndefined();
  });
});
