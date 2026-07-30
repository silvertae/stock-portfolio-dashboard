import { sleep } from "./time.js";

export type TossRateLimitGroup =
  | "AUTH"
  | "MARKET_DATA"
  | "MARKET_DATA_CHART"
  | "STOCK"
  | "MARKET_INFO"
  | "ACCOUNT";

export const defaultRateLimits: Record<TossRateLimitGroup, number> = {
  AUTH: 5,
  MARKET_DATA: 10,
  MARKET_DATA_CHART: 5,
  STOCK: 5,
  MARKET_INFO: 3,
  ACCOUNT: 1,
};

type Sleep = typeof sleep;

class TokenBucket {
  #capacity: number;
  #refillPerSecond: number;
  #tokens: number;
  #lastRefillAt: number;
  #blockedUntil = 0;

  constructor(
    requestsPerSecond: number,
    private readonly now: () => number,
    private readonly wait: Sleep,
  ) {
    this.#capacity = requestsPerSecond;
    this.#refillPerSecond = requestsPerSecond;
    this.#tokens = requestsPerSecond;
    this.#lastRefillAt = now();
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    while (true) {
      const now = this.now();

      if (now < this.#blockedUntil) {
        await this.wait(this.#blockedUntil - now, signal);
        continue;
      }

      this.#refill(now);

      if (this.#tokens >= 1) {
        this.#tokens -= 1;
        return;
      }

      const waitMs = Math.ceil(
        ((1 - this.#tokens) / this.#refillPerSecond) * 1_000,
      );
      await this.wait(waitMs, signal);
    }
  }

  observe(headers: Headers): void {
    const limit = readNonNegativeNumber(headers.get("X-RateLimit-Limit"));
    const remaining = readNonNegativeNumber(
      headers.get("X-RateLimit-Remaining"),
    );
    const resetSeconds = readNonNegativeNumber(
      headers.get("X-RateLimit-Reset"),
    );
    const now = this.now();

    this.#refill(now);

    if (limit !== undefined && limit > 0) {
      this.#capacity = limit;
      this.#refillPerSecond = limit;
    }

    if (remaining !== undefined) {
      this.#tokens = Math.min(remaining, this.#capacity);
    }

    if (remaining === 0 && resetSeconds !== undefined) {
      this.#blockedUntil = now + resetSeconds * 1_000;
    }

    this.#lastRefillAt = now;
  }

  snapshot() {
    this.#refill(this.now());
    return {
      capacity: this.#capacity,
      tokens: this.#tokens,
      blockedUntil: this.#blockedUntil,
    };
  }

  #refill(now: number): void {
    if (now <= this.#lastRefillAt) {
      return;
    }

    const elapsedSeconds = (now - this.#lastRefillAt) / 1_000;
    this.#tokens = Math.min(
      this.#capacity,
      this.#tokens + elapsedSeconds * this.#refillPerSecond,
    );
    this.#lastRefillAt = now;
  }
}

function readNonNegativeNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }

  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

export class TossRateLimiter {
  readonly #buckets: Record<TossRateLimitGroup, TokenBucket>;

  constructor(
    limits: Record<TossRateLimitGroup, number> = defaultRateLimits,
    now: () => number = Date.now,
    wait: Sleep = sleep,
  ) {
    this.#buckets = Object.fromEntries(
      Object.entries(limits).map(([group, limit]) => [
        group,
        new TokenBucket(limit, now, wait),
      ]),
    ) as Record<TossRateLimitGroup, TokenBucket>;
  }

  acquire(group: TossRateLimitGroup, signal?: AbortSignal): Promise<void> {
    return this.#buckets[group].acquire(signal);
  }

  observe(group: TossRateLimitGroup, headers: Headers): void {
    this.#buckets[group].observe(headers);
  }

  snapshot(group: TossRateLimitGroup) {
    return this.#buckets[group].snapshot();
  }
}
