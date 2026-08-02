import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePortfolioApi } from "../api/usePortfolioApi";
import { SymbolSearch } from "./SymbolSearch";

vi.mock("../api/usePortfolioApi", () => ({
  usePortfolioApi: vi.fn(),
}));

const master = {
  generatedAt: "2026-08-02",
  symbols: [
    {
      currency: "KRW",
      market: "KOSPI",
      name: "삼성전자",
      symbol: "005930",
    },
    {
      currency: "USD",
      market: "NASDAQ",
      name: "Apple Inc.",
      symbol: "AAPL",
    },
  ],
};

const getPrices = vi.fn();
const getStocks = vi.fn();

function renderSearch(onVerifiedSymbol = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <SymbolSearch onVerifiedSymbol={onVerifiedSymbol} />
    </QueryClientProvider>,
  );

  return { onVerifiedSymbol };
}

describe("SymbolSearch", () => {
  beforeEach(() => {
    getPrices.mockReset();
    getStocks.mockReset();
    vi.mocked(usePortfolioApi).mockReturnValue({
      getExchangeRate: vi.fn(),
      getPrices,
      getStocks,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(master), {
            headers: { "content-type": "application/json" },
          }),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows ranked suggestions and explains an unsupported Toss symbol", async () => {
    getStocks.mockResolvedValue({ result: [] });
    renderSearch();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "aapl" },
    });

    const option = await screen.findByRole("option", { name: /Apple Inc./ });
    fireEvent.click(option);

    await waitFor(() => expect(getStocks).toHaveBeenCalledWith(["AAPL"]));
    expect(
      await screen.findByText(
        "토스증권에서 지원하지 않거나 상장폐지된 종목입니다.",
      ),
    ).toBeInTheDocument();
    expect(getPrices).not.toHaveBeenCalled();
  });

  it("verifies a selected candidate and returns its latest stock and price data", async () => {
    getStocks.mockResolvedValue({
      result: [
        {
          currency: "USD",
          englishName: "Apple Inc.",
          market: "NASDAQ",
          name: "Apple Inc.",
          securityType: "COMMON_STOCK",
          sharesOutstanding: "100",
          status: "ACTIVE",
          symbol: "AAPL",
        },
      ],
    });
    getPrices.mockResolvedValue({
      result: [
        {
          currency: "USD",
          lastPrice: "210.25",
          symbol: "AAPL",
          timestamp: "2026-08-02T00:00:00+00:00",
        },
      ],
    });
    const { onVerifiedSymbol } = renderSearch();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "aapl" },
    });

    const option = await screen.findByRole("option", { name: /Apple Inc./ });
    fireEvent.click(option);

    await waitFor(() => expect(onVerifiedSymbol).toHaveBeenCalledOnce());
    expect(onVerifiedSymbol).toHaveBeenCalledWith(
      expect.objectContaining({
        candidate: expect.objectContaining({ symbol: "AAPL" }),
      }),
    );
  });
});
