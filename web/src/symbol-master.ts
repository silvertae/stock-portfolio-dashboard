import {
  searchSymbols,
  symbolMasterSchema,
  type SymbolMaster,
  type SymbolMasterEntry,
} from "@stock-portfolio/shared/symbols";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

const SYMBOL_MASTER_URL = "/data/symbols.json";

export async function fetchSymbolMaster(
  fetchImplementation: typeof fetch = fetch,
): Promise<SymbolMaster> {
  const response = await fetchImplementation(SYMBOL_MASTER_URL);

  if (!response.ok) {
    throw new Error("종목 검색 데이터를 불러오지 못했습니다.");
  }

  return symbolMasterSchema.parse(await response.json());
}

export function useSymbolSuggestions(query: string): {
  error: Error | null;
  isLoading: boolean;
  suggestions: SymbolMasterEntry[];
} {
  const hasQuery = query.trim().length > 0;
  const masterQuery = useQuery({
    enabled: hasQuery,
    queryFn: () => fetchSymbolMaster(),
    queryKey: ["symbol-master"],
    staleTime: Infinity,
  });
  const suggestions = useMemo(
    () =>
      masterQuery.data === undefined
        ? []
        : searchSymbols(masterQuery.data.symbols, query),
    [masterQuery.data, query],
  );

  return {
    error:
      masterQuery.error instanceof Error
        ? masterQuery.error
        : masterQuery.error === null
          ? null
          : new Error("종목 검색 데이터를 불러오지 못했습니다."),
    isLoading: masterQuery.isLoading,
    suggestions,
  };
}
