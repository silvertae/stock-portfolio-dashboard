import type { Price, StockInfo } from "@stock-portfolio/shared/contracts";
import type { SymbolMasterEntry } from "@stock-portfolio/shared/symbols";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { PortfolioApiError } from "../api/client";
import { usePortfolioApi } from "../api/usePortfolioApi";
import { useSymbolSuggestions } from "../symbol-master";

export type VerifiedSymbol = {
  candidate: SymbolMasterEntry;
  price: Price | null;
  stock: StockInfo;
};

type VerificationRequest = {
  candidate: SymbolMasterEntry;
  requestId: number;
};

type VerificationResult = VerifiedSymbol & {
  requestId: number;
};

type SymbolSearchProps = {
  onVerifiedSymbol(symbol: VerifiedSymbol): void;
};

function matchingStock(
  stocks: StockInfo[],
  candidate: SymbolMasterEntry,
): StockInfo | undefined {
  return stocks.find(
    (stock) => stock.symbol.toUpperCase() === candidate.symbol.toUpperCase(),
  );
}

function verificationError(error: unknown): string {
  if (error instanceof PortfolioApiError) {
    if (error.kind === "authentication-expired") {
      return "종목을 확인하려면 다시 로그인해 주세요.";
    }

    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "종목 정보를 확인하지 못했습니다. 다시 시도해 주세요.";
}

export function SymbolSearch({ onVerifiedSymbol }: SymbolSearchProps) {
  const api = usePortfolioApi();
  const listId = useId();
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const latestVerificationRequestId = useRef(0);
  const {
    error: suggestionError,
    isLoading,
    suggestions,
  } = useSymbolSuggestions(query);
  const verification = useMutation({
    mutationFn: async ({
      candidate,
      requestId,
    }: VerificationRequest): Promise<VerificationResult> => {
      const stockResponse = await api.getStocks([candidate.symbol]);
      const stock = matchingStock(stockResponse.result, candidate);

      if (stock === undefined) {
        throw new Error("토스증권에서 지원하지 않거나 상장폐지된 종목입니다.");
      }

      const priceResponse = await api.getPrices([stock.symbol]);
      const price = priceResponse.result.find(
        (item) => item.symbol.toUpperCase() === stock.symbol.toUpperCase(),
      );

      return { candidate, price: price ?? null, requestId, stock };
    },
    onSuccess: ({ requestId, ...symbol }) => {
      if (requestId !== latestVerificationRequestId.current) {
        return;
      }

      setQuery(`${symbol.stock.name} (${symbol.stock.symbol})`);
      onVerifiedSymbol(symbol);
    },
  });

  useEffect(() => {
    setActiveIndex(suggestions.length === 0 ? -1 : 0);
  }, [query, suggestions.length]);

  const showResults = isOpen && query.trim().length > 0;

  function select(candidate: SymbolMasterEntry) {
    setIsOpen(false);
    const requestId = latestVerificationRequestId.current + 1;

    latestVerificationRequestId.current = requestId;
    verification.mutate({ candidate, requestId });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showResults || suggestions.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % suggestions.length);
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) =>
        index <= 0 ? suggestions.length - 1 : index - 1,
      );
    }

    if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      select(suggestions[activeIndex] as SymbolMasterEntry);
    }

    if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div className="symbol-search">
      <label className="market-search" htmlFor={listId}>
        <span className="sr-only">종목 검색</span>
        <input
          aria-autocomplete="list"
          aria-controls={showResults ? `${listId}-results` : undefined}
          aria-expanded={showResults}
          aria-activedescendant={
            activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
          }
          autoComplete="off"
          id={listId}
          onChange={(event) => {
            setQuery(event.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="종목명 또는 티커 검색"
          role="combobox"
          type="search"
          value={query}
        />
      </label>

      {showResults ? (
        <div className="symbol-search__results" id={`${listId}-results`}>
          {isLoading ? (
            <p role="status">종목 목록을 불러오는 중입니다.</p>
          ) : null}
          {suggestionError !== null ? (
            <p className="symbol-search__error" role="alert">
              {suggestionError.message}
            </p>
          ) : null}
          {!isLoading &&
          suggestionError === null &&
          suggestions.length === 0 ? (
            <p role="status">일치하는 검색 후보가 없습니다.</p>
          ) : null}
          {suggestions.length > 0 ? (
            <ul aria-label="종목 검색 후보" role="listbox">
              {suggestions.map((candidate, index) => (
                <li id={`${listId}-option-${index}`} key={candidate.symbol}>
                  <button
                    aria-selected={activeIndex === index}
                    className={
                      activeIndex === index
                        ? "symbol-search__option is-active"
                        : "symbol-search__option"
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => select(candidate)}
                    role="option"
                    type="button"
                  >
                    <span className="asset-badge" aria-hidden="true">
                      {candidate.symbol.slice(0, 1)}
                    </span>
                    <span className="symbol-search__identity">
                      <strong>{candidate.name}</strong>
                      <small>{candidate.symbol}</small>
                    </span>
                    <span>{candidate.market}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {verification.isPending ? (
        <p className="symbol-search__status" role="status">
          토스증권에서 종목과 현재가를 확인하는 중입니다.
        </p>
      ) : null}
      {verification.isError ? (
        <p className="symbol-search__error" role="alert">
          {verificationError(verification.error)}
        </p>
      ) : null}
    </div>
  );
}
