import type { VerifiedSymbol } from "../components/SymbolSearch";

export const MAX_WATCHLIST_ITEMS = 200;

export type WatchlistItem = {
  addedAt: Date;
  currency: string;
  market: string;
  name: string;
  sortOrder: number;
  symbol: string;
  updatedAt: Date;
};

export function normalizedSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function sortWatchlist(items: WatchlistItem[]): WatchlistItem[] {
  return [...items].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder ||
      left.symbol.localeCompare(right.symbol),
  );
}

export function uniqueSymbols(items: WatchlistItem[]): string[] {
  return [
    ...new Set(items.map((item) => normalizedSymbol(item.symbol))),
  ].sort();
}

export function createWatchlistItem(
  symbol: VerifiedSymbol,
  sortOrder: number,
  now = new Date(),
): WatchlistItem {
  return {
    addedAt: now,
    currency: symbol.stock.currency,
    market: symbol.stock.market,
    name: symbol.stock.name,
    sortOrder,
    symbol: normalizedSymbol(symbol.stock.symbol),
    updatedAt: now,
  };
}

export function appendWatchlistItem(
  items: WatchlistItem[],
  item: WatchlistItem,
): WatchlistItem[] {
  if (items.some((current) => current.symbol === item.symbol)) {
    return items;
  }

  if (items.length >= MAX_WATCHLIST_ITEMS) {
    throw new Error(
      `와치리스트는 최대 ${MAX_WATCHLIST_ITEMS}개까지 추가할 수 있습니다.`,
    );
  }

  return sortWatchlist([...items, item]);
}

export function removeWatchlistItem(
  items: WatchlistItem[],
  symbol: string,
): WatchlistItem[] {
  return items.filter((item) => item.symbol !== normalizedSymbol(symbol));
}

export function reorderWatchlistItem(
  items: WatchlistItem[],
  symbol: string,
  direction: "down" | "up",
  now = new Date(),
): WatchlistItem[] {
  const ordered = sortWatchlist(items);
  const index = ordered.findIndex(
    (item) => item.symbol === normalizedSymbol(symbol),
  );
  const targetIndex = direction === "up" ? index - 1 : index + 1;

  if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
    return items;
  }

  const reordered = [...ordered];
  const current = reordered[index] as WatchlistItem;
  reordered[index] = reordered[targetIndex] as WatchlistItem;
  reordered[targetIndex] = current;

  return reordered.map((item, sortOrder) => ({
    ...item,
    sortOrder,
    updatedAt: now,
  }));
}
