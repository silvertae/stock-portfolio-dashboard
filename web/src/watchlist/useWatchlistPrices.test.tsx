import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { usePortfolioApi } from "../api/usePortfolioApi";
import type { WatchlistItem } from "./model";
import { useWatchlistPrices } from "./useWatchlistPrices";

vi.mock("../api/usePortfolioApi", () => ({
  usePortfolioApi: vi.fn(),
}));

function item(symbol: string, sortOrder: number): WatchlistItem {
  return {
    addedAt: new Date(),
    currency: "USD",
    market: "NASDAQ",
    name: symbol,
    sortOrder,
    symbol,
    updatedAt: new Date(),
  };
}

function Prices({ items }: { items: WatchlistItem[] }) {
  const prices = useWatchlistPrices(items, true);

  return (
    <p>{prices.data?.map((price) => price.symbol).join(",") ?? "loading"}</p>
  );
}

describe("useWatchlistPrices", () => {
  it("requests normalized unique symbols once and reuses the query cache", async () => {
    const getPrices = vi.fn(async () => ({
      result: [
        {
          currency: "USD",
          lastPrice: "200",
          symbol: "AAPL",
          timestamp: "2026-08-02T00:00:00.000Z",
        },
        {
          currency: "KRW",
          lastPrice: "70000",
          symbol: "005930",
          timestamp: "2026-08-02T00:00:00.000Z",
        },
      ],
    }));
    vi.mocked(usePortfolioApi).mockReturnValue({
      getExchangeRate: vi.fn(),
      getPrices,
      getStocks: vi.fn(),
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const items = [item("aapl", 0), item("AAPL", 1), item("005930", 2)];
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Prices items={items} />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByText("AAPL,005930")).toBeInTheDocument(),
    );
    expect(getPrices).toHaveBeenCalledOnce();
    expect(getPrices).toHaveBeenCalledWith(["005930", "AAPL"]);

    rerender(
      <QueryClientProvider client={queryClient}>
        <Prices items={[...items]} />
      </QueryClientProvider>,
    );

    expect(getPrices).toHaveBeenCalledOnce();
  });
});
