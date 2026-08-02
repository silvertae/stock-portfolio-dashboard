import { useState } from "react";

import { PortfolioQueryProvider } from "./api/QueryProvider";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { AuthenticationGate } from "./components/AuthenticationGate";
import { AppShell } from "./components/AppShell";
import type { VerifiedSymbol } from "./components/SymbolSearch";
import { WatchlistCard } from "./components/WatchlistCard";
import { allocations, holdings, portfolioSummary } from "./mock-data";
import { useWatchlist } from "./watchlist/useWatchlist";
import { useWatchlistPrices } from "./watchlist/useWatchlistPrices";

const periods = ["1D", "1W", "1M", "1Y"] as const;

function formatWon(value: number) {
  return new Intl.NumberFormat("ko-KR", {
    currency: "KRW",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(value);
}

function AssetBadge({ symbol }: { symbol: string }) {
  return (
    <span className="asset-badge" aria-hidden="true">
      {symbol.slice(0, 1)}
    </span>
  );
}

function formatCurrentPrice(symbol: VerifiedSymbol): string {
  if (symbol.price === null) {
    return "현재가를 제공하지 않습니다";
  }

  return new Intl.NumberFormat(
    symbol.price.currency === "KRW" ? "ko-KR" : "en-US",
    {
      currency: symbol.price.currency,
      maximumFractionDigits: symbol.price.currency === "KRW" ? 0 : 2,
      style: "currency",
    },
  ).format(Number(symbol.price.lastPrice));
}

function PortfolioDashboard({
  selectedSymbol,
  watchlist,
}: {
  selectedSymbol: VerifiedSymbol | null;
  watchlist: ReturnType<typeof useWatchlist>;
}) {
  const [period, setPeriod] = useState<(typeof periods)[number]>("1D");
  const pricesQuery = useWatchlistPrices(
    watchlist.items,
    watchlist.isAvailable,
  );
  return (
    <main className="dashboard-main" id="overview">
      <section className="page-heading">
        <div>
          <p className="eyebrow">GLOBAL OVERVIEW</p>
          <h1>Portfolio Overview</h1>
          <p>목표 비중과 자산 흐름을 한눈에 확인하세요.</p>
        </div>
        <div className="market-status">
          <span className="status-dot" />
          미국장 개장 전
        </div>
      </section>

      {selectedSymbol !== null ? (
        <section
          aria-label="선택한 종목"
          className="selected-symbol-card"
          id="selected-symbol"
        >
          <AssetBadge symbol={selectedSymbol.stock.symbol} />
          <div>
            <p className="card-label">SELECTED SYMBOL</p>
            <strong>{selectedSymbol.stock.name}</strong>
            <span>
              {selectedSymbol.stock.symbol} · {selectedSymbol.stock.market}
            </span>
          </div>
          <div className="selected-symbol-card__price">
            <strong>{formatCurrentPrice(selectedSymbol)}</strong>
            <span>
              {selectedSymbol.price?.timestamp === undefined ||
              selectedSymbol.price.timestamp === null
                ? "현재가 시각 없음"
                : `기준 ${new Date(selectedSymbol.price.timestamp).toLocaleString("ko-KR")}`}
            </span>
          </div>
        </section>
      ) : null}

      <section className="bento-grid" aria-label="포트폴리오 요약">
        <article className="card asset-card" id="chart">
          <div className="card-heading asset-card__heading">
            <div>
              <p className="card-label">TOTAL ASSET VALUE</p>
              <div className="asset-value">
                <strong>{formatWon(portfolioSummary.totalValue)}</strong>
                <span>+{portfolioSummary.change}%</span>
              </div>
            </div>
            <div className="period-switcher" aria-label="차트 기간">
              {periods.map((item) => (
                <button
                  aria-pressed={period === item}
                  className={period === item ? "is-active" : undefined}
                  key={item}
                  onClick={() => setPeriod(item)}
                  type="button"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="chart" aria-label={`${period} 자산 가치 목업 차트`}>
            <div className="chart__grid" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <img alt="" aria-hidden="true" src="/assets/portfolio-chart.svg" />
          </div>
        </article>

        <article className="card allocation-card" id="planner">
          <div className="card-heading">
            <div>
              <p className="card-label">TARGET MIX</p>
              <h2>Allocation</h2>
            </div>
            <span className="card-meta">100%</span>
          </div>
          <div className="donut" aria-label="목표 비중 100%">
            <div className="donut__center">
              <span>Invested</span>
              <strong>85%</strong>
            </div>
          </div>
          <ul className="allocation-list">
            {allocations.map((item) => (
              <li key={item.label}>
                <span
                  className="legend-dot"
                  style={{ backgroundColor: item.color }}
                />
                <span>{item.label}</span>
                <strong>{item.weight}%</strong>
              </li>
            ))}
          </ul>
        </article>

        <WatchlistCard
          error={watchlist.error}
          isAvailable={watchlist.isAvailable}
          isLoading={watchlist.isLoading}
          isMutating={watchlist.isMutating}
          items={watchlist.items}
          onRemove={watchlist.remove}
          onReorder={watchlist.reorder}
          previousPrices={pricesQuery.previousPrices}
          prices={pricesQuery.data}
          pricesError={pricesQuery.error}
          pricesLoading={pricesQuery.isLoading}
        />

        <article className="card holdings-card" id="holdings">
          <div className="card-heading holdings-card__heading">
            <div>
              <p className="card-label">MODEL PORTFOLIO</p>
              <h2>Target Holdings</h2>
            </div>
            <span className="card-meta">Updated just now</span>
          </div>
          <div className="table-scroll">
            <table>
              <caption className="sr-only">목업 포트폴리오 목표 비중</caption>
              <thead>
                <tr>
                  <th scope="col">Asset</th>
                  <th scope="col">Price</th>
                  <th scope="col">Weight</th>
                  <th scope="col">Allocation</th>
                  <th scope="col">Est. shares</th>
                </tr>
              </thead>
              <tbody>
                {holdings.map((holding) => (
                  <tr key={holding.symbol}>
                    <td>
                      <div className="asset-cell">
                        <AssetBadge symbol={holding.symbol} />
                        <span>
                          <strong>{holding.name}</strong>
                          <small>{holding.symbol}</small>
                        </span>
                      </div>
                    </td>
                    <td>{holding.price}</td>
                    <td>
                      <span className="weight-pill">{holding.weight}</span>
                    </td>
                    <td>{holding.allocation}</td>
                    <td>{holding.estimatedShares}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    </main>
  );
}

function PortfolioApplication() {
  const { isFirebaseAvailable, status, user } = useAuth();
  const [selectedSymbol, setSelectedSymbol] = useState<VerifiedSymbol | null>(
    null,
  );
  const watchlist = useWatchlist();

  function handleVerifiedSymbol(symbol: VerifiedSymbol) {
    setSelectedSymbol(symbol);
    watchlist.add(symbol);
  }

  return (
    <AppShell onVerifiedSymbol={handleVerifiedSymbol}>
      {isFirebaseAvailable && status === "signed-out" ? (
        <AuthenticationGate />
      ) : (
        <>
          {isFirebaseAvailable && status === "loading" ? (
            <div className="authentication-loading" role="status">
              로그인 상태를 확인하고 있습니다.
            </div>
          ) : null}
          {user !== null ? (
            <p className="owner-hint" role="status">
              Firebase UID: <code>{user.uid}</code>
            </p>
          ) : null}
          <PortfolioDashboard
            selectedSymbol={selectedSymbol}
            watchlist={watchlist}
          />
        </>
      )}
    </AppShell>
  );
}

export function App() {
  return (
    <PortfolioQueryProvider>
      <AuthProvider>
        <PortfolioApplication />
      </AuthProvider>
    </PortfolioQueryProvider>
  );
}
