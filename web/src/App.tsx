import { APP_NAME } from "@stock-portfolio/shared";
import { useState } from "react";

import { allocations, holdings, movers, portfolioSummary } from "./mock-data";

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

export function App() {
  const [period, setPeriod] = useState<(typeof periods)[number]>("1D");

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <div className="topbar__brand-row">
          <a aria-label={APP_NAME} className="brand" href="#overview">
            EquiTrade
          </a>
          <nav className="topbar__nav" aria-label="주 메뉴">
            <a className="is-active" href="#overview">
              Dashboard
            </a>
            <a href="#holdings">Markets</a>
            <a href="#planner">Planner</a>
          </nav>
        </div>
        <div className="topbar__actions">
          <label className="market-search">
            <span className="sr-only">종목 검색</span>
            <input placeholder="종목명 또는 티커 검색" type="search" />
          </label>
          <span className="mock-pill">Mock data</span>
          <span className="profile-badge" aria-label="로컬 사용자">
            ST
          </span>
        </div>
      </header>

      <aside className="sidebar">
        <div className="sidebar__heading">
          <strong>Portfolio</strong>
          <span>PERSONAL WORKSPACE</span>
        </div>
        <nav className="sidebar__nav" aria-label="포트폴리오 메뉴">
          <a className="is-active" href="#overview">
            <span aria-hidden="true">▦</span>
            Dashboard
          </a>
          <a href="#chart">
            <span aria-hidden="true">⌁</span>
            Chart
          </a>
          <a href="#planner">
            <span aria-hidden="true">◎</span>
            Portfolio Planner
          </a>
          <a href="#holdings">
            <span aria-hidden="true">▤</span>
            Watchlist
          </a>
        </nav>
        <div className="sidebar__footer">
          <p>Local preview</p>
          <span>실제 API 연결 전 목업 화면</span>
        </div>
      </aside>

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
              <img
                alt=""
                aria-hidden="true"
                src="/assets/portfolio-chart.svg"
              />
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

          <article className="card movers-card">
            <div className="card-heading">
              <div>
                <p className="card-label">WATCHLIST</p>
                <h2>Top Movers</h2>
              </div>
              <button className="text-button" type="button">
                View all
              </button>
            </div>
            <ul className="mover-list">
              {movers.map((item) => (
                <li key={item.symbol}>
                  <AssetBadge symbol={item.symbol} />
                  <div className="mover-list__identity">
                    <strong>{item.name}</strong>
                    <span>{item.symbol}</span>
                  </div>
                  <div className="mover-list__price">
                    <strong>
                      {item.currency === "KRW" ? "₩" : "$"}
                      {item.price}
                    </strong>
                    <span>+{item.change}%</span>
                  </div>
                </li>
              ))}
            </ul>
          </article>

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
    </div>
  );
}
