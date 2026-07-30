import { describe, expect, it } from "vitest";

import { BoundedTtlCache } from "./cache.js";

describe("BoundedTtlCache", () => {
  it("expires values according to its TTL", () => {
    let now = 1_000;
    const cache = new BoundedTtlCache<string>(2, 100, () => now);

    cache.set("A", "first");
    now = 1_099;
    expect(cache.get("A")).toBe("first");

    now = 1_100;
    expect(cache.get("A")).toBeUndefined();
  });

  it("evicts the least recently used entry at its bound", () => {
    const cache = new BoundedTtlCache<string>(2, 100);

    cache.set("A", "first");
    cache.set("B", "second");
    expect(cache.get("A")).toBe("first");
    cache.set("C", "third");

    expect(cache.get("A")).toBe("first");
    expect(cache.get("B")).toBeUndefined();
    expect(cache.get("C")).toBe("third");
  });
});
