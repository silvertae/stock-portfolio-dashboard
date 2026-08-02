import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VerifiedSymbol } from "../components/SymbolSearch";
import {
  deleteWatchlistItem,
  readWatchlist,
  saveWatchlistItem,
  saveWatchlistOrder,
} from "./firestore";
import type { WatchlistItem } from "./model";
import { useWatchlist } from "./useWatchlist";

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ user: { uid: "owner-uid" } }),
}));

vi.mock("../firebase", () => ({ firestore: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
  orderBy: vi.fn(),
  query: vi.fn(),
}));

vi.mock("./firestore", () => ({
  deleteWatchlistItem: vi.fn(),
  readWatchlist: vi.fn(),
  saveWatchlistItem: vi.fn(),
  saveWatchlistOrder: vi.fn(),
  watchlistItemFromDocument: vi.fn(),
}));

const apple = {
  candidate: {
    currency: "USD",
    market: "NASDAQ",
    name: "Apple Inc.",
    symbol: "AAPL",
  },
  price: null,
  stock: {
    currency: "USD",
    englishName: "Apple Inc.",
    market: "NASDAQ",
    name: "Apple Inc.",
    securityType: "COMMON_STOCK",
    sharesOutstanding: "100",
    status: "ACTIVE",
    symbol: "AAPL",
  },
} satisfies VerifiedSymbol;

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

function wrapper({ children }: PropsWithChildren) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useWatchlist", () => {
  beforeEach(() => {
    vi.mocked(deleteWatchlistItem).mockReset();
    vi.mocked(readWatchlist).mockReset();
    vi.mocked(saveWatchlistItem).mockReset();
    vi.mocked(saveWatchlistOrder).mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("rolls back an optimistic symbol addition when the Firestore write fails", async () => {
    vi.mocked(readWatchlist).mockResolvedValue([]);
    vi.mocked(saveWatchlistItem).mockRejectedValue(new Error("write failed"));
    const { result } = renderHook(() => useWatchlist(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.add(apple));

    await waitFor(() =>
      expect(result.current.items.map((current) => current.symbol)).toEqual([
        "AAPL",
      ]),
    );
    await waitFor(() => expect(result.current.items).toEqual([]));
    expect(result.current.error).toEqual(new Error("write failed"));
  });

  it("rolls back an optimistic reorder when the batch write fails", async () => {
    vi.mocked(readWatchlist).mockResolvedValue([
      item("AAPL", 0),
      item("MSFT", 1),
    ]);
    vi.mocked(saveWatchlistOrder).mockRejectedValue(new Error("batch failed"));
    const { result } = renderHook(() => useWatchlist(), { wrapper });

    await waitFor(() => expect(result.current.items).toHaveLength(2));

    act(() => result.current.reorder("MSFT", "up"));

    await waitFor(() =>
      expect(result.current.items.map((current) => current.symbol)).toEqual([
        "MSFT",
        "AAPL",
      ]),
    );
    await waitFor(() =>
      expect(result.current.items.map((current) => current.symbol)).toEqual([
        "AAPL",
        "MSFT",
      ]),
    );
  });

  it("rolls back an optimistic deletion when the Firestore write fails", async () => {
    vi.mocked(readWatchlist).mockResolvedValue([item("AAPL", 0)]);
    vi.mocked(deleteWatchlistItem).mockRejectedValue(
      new Error("delete failed"),
    );
    const { result } = renderHook(() => useWatchlist(), { wrapper });

    await waitFor(() => expect(result.current.items).toHaveLength(1));

    act(() => result.current.remove("AAPL"));

    await waitFor(() => expect(result.current.items).toEqual([]));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
  });

  it("blocks the 201st symbol before making a Firestore write", async () => {
    vi.mocked(readWatchlist).mockResolvedValue(
      Array.from({ length: 200 }, (_, index) => item(`S${index}`, index)),
    );
    const { result } = renderHook(() => useWatchlist(), { wrapper });

    await waitFor(() => expect(result.current.items).toHaveLength(200));

    act(() => result.current.add(apple));

    expect(saveWatchlistItem).not.toHaveBeenCalled();
    expect(result.current.error).toEqual(
      new Error("와치리스트는 최대 200개까지 추가할 수 있습니다."),
    );
  });
});
