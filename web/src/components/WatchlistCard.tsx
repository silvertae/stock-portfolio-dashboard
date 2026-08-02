import type { Price } from "@stock-portfolio/shared/contracts";

import type { WatchlistItem } from "../watchlist/model";

type WatchlistCardProps = {
  error: unknown;
  isAvailable: boolean;
  isLoading: boolean;
  isMutating: boolean;
  items: WatchlistItem[];
  onRemove(symbol: string): void;
  onReorder(symbol: string, direction: "down" | "up"): void;
  previousPrices: Price[] | undefined;
  prices: Price[] | undefined;
  pricesError: unknown;
  pricesLoading: boolean;
};

function AssetBadge({ symbol }: { symbol: string }) {
  return (
    <span className="asset-badge" aria-hidden="true">
      {symbol.slice(0, 1)}
    </span>
  );
}

function formatPrice(price: Price | undefined): string {
  if (price === undefined) {
    return "현재가 없음";
  }

  return new Intl.NumberFormat(price.currency === "KRW" ? "ko-KR" : "en-US", {
    currency: price.currency,
    maximumFractionDigits: price.currency === "KRW" ? 0 : 2,
    style: "currency",
  }).format(Number(price.lastPrice));
}

function formatAmount(value: number, currency: string): string {
  return new Intl.NumberFormat(currency === "KRW" ? "ko-KR" : "en-US", {
    currency,
    maximumFractionDigits: currency === "KRW" ? 0 : 2,
    style: "currency",
  }).format(value);
}

function priceMovement(price: Price | undefined, previous: Price | undefined) {
  if (
    price === undefined ||
    previous === undefined ||
    price.currency !== previous.currency
  ) {
    return null;
  }

  const amount = Number(price.lastPrice) - Number(previous.lastPrice);

  if (!Number.isFinite(amount) || amount === 0) {
    return null;
  }

  return {
    direction: amount > 0 ? "positive" : "negative",
    text: `${amount > 0 ? "+" : "−"}${formatAmount(Math.abs(amount), price.currency)}`,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "와치리스트를 불러오지 못했습니다. 다시 시도해 주세요.";
}

export function WatchlistCard({
  error,
  isAvailable,
  isLoading,
  isMutating,
  items,
  onRemove,
  onReorder,
  previousPrices,
  prices,
  pricesError,
  pricesLoading,
}: WatchlistCardProps) {
  const pricesBySymbol = new Map(
    prices?.map((price) => [price.symbol.toUpperCase(), price]),
  );
  const previousPricesBySymbol = new Map(
    previousPrices?.map((price) => [price.symbol.toUpperCase(), price]),
  );

  return (
    <article className="card movers-card" id="watchlist">
      <div className="card-heading">
        <div>
          <p className="card-label">WATCHLIST</p>
          <h2>Saved symbols</h2>
        </div>
        <span className="card-meta">{items.length} / 200</span>
      </div>

      {!isAvailable ? (
        <p className="watchlist-empty" role="status">
          Firebase를 설정하면 검색한 종목을 와치리스트에 저장할 수 있습니다.
        </p>
      ) : null}
      {isAvailable && isLoading ? (
        <p className="watchlist-empty" role="status">
          와치리스트를 불러오는 중입니다.
        </p>
      ) : null}
      {error != null || pricesError != null ? (
        <p className="watchlist-error" role="alert">
          {errorMessage(error ?? pricesError)}
        </p>
      ) : null}
      {isAvailable && !isLoading && items.length === 0 ? (
        <p className="watchlist-empty">
          검색창에서 종목을 선택하면 여기에 추가됩니다.
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul
          className="mover-list watchlist-list"
          aria-label="저장한 와치리스트"
        >
          {items.map((item, index) => {
            const price = pricesBySymbol.get(item.symbol);
            const movement = priceMovement(
              price,
              previousPricesBySymbol.get(item.symbol),
            );

            return (
              <li key={item.symbol}>
                <AssetBadge symbol={item.symbol} />
                <div className="mover-list__identity">
                  <strong>{item.name}</strong>
                  <span>
                    {item.symbol} · {item.market}
                  </span>
                </div>
                <div className="mover-list__price">
                  <strong>
                    {pricesLoading ? "갱신 중" : formatPrice(price)}
                  </strong>
                  <span>
                    {movement === null ? (
                      price?.timestamp === undefined ||
                      price.timestamp === null ? (
                        "현재가 시각 없음"
                      ) : (
                        new Date(price.timestamp).toLocaleTimeString("ko-KR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      )
                    ) : (
                      <span
                        className={`watchlist-change is-${movement.direction}`}
                      >
                        직전 갱신 대비 {movement.text}
                      </span>
                    )}
                  </span>
                </div>
                <div className="watchlist-actions">
                  <button
                    aria-label={`${item.name} 위로 이동`}
                    disabled={isMutating || index === 0}
                    onClick={() => onReorder(item.symbol, "up")}
                    type="button"
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`${item.name} 아래로 이동`}
                    disabled={isMutating || index === items.length - 1}
                    onClick={() => onReorder(item.symbol, "down")}
                    type="button"
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`${item.name} 삭제`}
                    className="watchlist-remove"
                    disabled={isMutating}
                    onClick={() => onRemove(item.symbol)}
                    type="button"
                  >
                    삭제
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </article>
  );
}
