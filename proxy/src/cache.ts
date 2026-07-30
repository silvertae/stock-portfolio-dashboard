type CacheEntry<Value> = {
  expiresAt: number;
  value: Value;
};

export class BoundedTtlCache<Value> {
  readonly #entries = new Map<string, CacheEntry<Value>>();

  constructor(
    readonly maxEntries: number,
    readonly ttlMs: number,
    readonly now: () => number = Date.now,
  ) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error("maxEntries must be a positive integer.");
    }

    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new Error("ttlMs must be greater than zero.");
    }
  }

  get(key: string): Value | undefined {
    const entry = this.#entries.get(key);

    if (entry === undefined) {
      return undefined;
    }

    if (entry.expiresAt <= this.now()) {
      this.#entries.delete(key);
      return undefined;
    }

    // Refresh insertion order so the bounded cache evicts the least-recently
    // accessed entry first.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: Value): void {
    this.#entries.delete(key);

    while (this.#entries.size >= this.maxEntries) {
      const oldestKey = this.#entries.keys().next().value;

      if (oldestKey === undefined) {
        break;
      }

      this.#entries.delete(oldestKey);
    }

    this.#entries.set(key, {
      expiresAt: this.now() + this.ttlMs,
      value,
    });
  }
}
