import { describe, expect, it } from "vitest";

import {
  MAX_WATCHLIST_ITEMS,
  appendWatchlistItem,
  reorderWatchlistItem,
  uniqueSymbols,
  type WatchlistItem,
} from "./model";

function item(symbol: string, sortOrder: number): WatchlistItem {
  return {
    addedAt: new Date("2026-08-02T00:00:00.000Z"),
    currency: "USD",
    market: "NASDAQ",
    name: symbol,
    sortOrder,
    symbol,
    updatedAt: new Date("2026-08-02T00:00:00.000Z"),
  };
}

describe("watchlist model", () => {
  it("deduplicates symbols into a stable price-query order", () => {
    expect(
      uniqueSymbols([item("aapl", 0), item("AAPL", 1), item("005930", 2)]),
    ).toEqual(["005930", "AAPL"]);
  });

  it("prevents duplicate additions and enforces the 200 item limit", () => {
    const original = [item("AAPL", 0)];

    expect(appendWatchlistItem(original, item("AAPL", 1))).toEqual(original);
    expect(() =>
      appendWatchlistItem(
        Array.from({ length: MAX_WATCHLIST_ITEMS }, (_, index) =>
          item(`S${index}`, index),
        ),
        item("OVER", MAX_WATCHLIST_ITEMS),
      ),
    ).toThrow("최대 200개");
  });

  it("moves an item and updates every saved sort order", () => {
    const updatedAt = new Date("2026-08-02T01:00:00.000Z");
    const reordered = reorderWatchlistItem(
      [item("AAPL", 0), item("MSFT", 1), item("NVDA", 2)],
      "NVDA",
      "up",
      updatedAt,
    );

    expect(reordered.map((current) => current.symbol)).toEqual([
      "AAPL",
      "NVDA",
      "MSFT",
    ]);
    expect(reordered.map((current) => current.sortOrder)).toEqual([0, 1, 2]);
    expect(reordered.every((current) => current.updatedAt === updatedAt)).toBe(
      true,
    );
  });
});
