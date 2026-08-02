import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Price } from "@stock-portfolio/shared/contracts";

import { usePortfolioApi } from "../api/usePortfolioApi";
import { uniqueSymbols, type WatchlistItem } from "./model";

export function watchlistPricesQueryKey(symbols: string[]) {
  return ["watchlist-prices", symbols] as const;
}

export function useWatchlistPrices(items: WatchlistItem[], enabled: boolean) {
  const api = usePortfolioApi();
  const symbols = useMemo(() => uniqueSymbols(items), [items]);

  const pricesQuery = useQuery({
    enabled: enabled && symbols.length > 0,
    queryFn: () => api.getPrices(symbols).then((response) => response.result),
    queryKey: watchlistPricesQueryKey(symbols),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const latestPrices = useRef<Price[] | undefined>(undefined);
  const [previousPrices, setPreviousPrices] = useState<Price[] | undefined>(
    undefined,
  );

  useEffect(() => {
    if (
      pricesQuery.data !== undefined &&
      pricesQuery.data !== latestPrices.current
    ) {
      setPreviousPrices(latestPrices.current);
      latestPrices.current = pricesQuery.data;
    }
  }, [pricesQuery.data]);

  return { ...pricesQuery, previousPrices };
}
