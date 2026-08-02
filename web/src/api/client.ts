import type {
  ExchangeRate,
  Price,
  StockInfo,
} from "@stock-portfolio/shared/contracts";

export type ApiErrorKind =
  | "authentication-expired"
  | "forbidden"
  | "invalid-request"
  | "upstream"
  | "unknown";

type ApiErrorEnvelope = {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
};

export class PortfolioApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly requestId?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PortfolioApiError";
  }
}

type PortfolioApiClientOptions = {
  baseUrl: string;
  fetch?: typeof fetch;
  getIdToken(): Promise<string | null>;
  onAuthenticationExpired(): void;
};

export type PortfolioApiClient = {
  getExchangeRate(query: {
    baseCurrency: "KRW" | "USD";
    dateTime?: string;
    quoteCurrency: "KRW" | "USD";
  }): Promise<ApiResult<ExchangeRate>>;
  getPrices(symbols: string[]): Promise<ApiResult<Price[]>>;
  getStocks(symbols: string[]): Promise<ApiResult<StockInfo[]>>;
};

export type ApiResult<Result> = {
  result: Result;
};

function errorKind(status: number): ApiErrorKind {
  if (status === 403) {
    return "forbidden";
  }

  if (status === 400) {
    return "invalid-request";
  }

  return status >= 500 ? "upstream" : "unknown";
}

function requestUrl(
  baseUrl: string,
  path: string,
  query: Record<string, string | undefined>,
): string {
  const url = new URL(path, baseUrl);

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

export function createPortfolioApiClient(
  options: PortfolioApiClientOptions,
): PortfolioApiClient {
  const fetchImplementation = options.fetch ?? fetch;

  async function get<Result>(
    path: string,
    query: Record<string, string | undefined>,
  ): Promise<ApiResult<Result>> {
    const idToken = await options.getIdToken();

    if (idToken === null) {
      options.onAuthenticationExpired();
      throw new PortfolioApiError(
        "로그인이 만료되었습니다. 다시 로그인해 주세요.",
        "authentication-expired",
      );
    }

    const response = await fetchImplementation(
      requestUrl(options.baseUrl, path, query),
      {
        headers: { Authorization: `Bearer ${idToken}` },
      },
    );
    const body = (await response.json().catch(() => ({}))) as ApiErrorEnvelope;

    if (response.ok) {
      return body as ApiResult<Result>;
    }

    if (response.status === 401) {
      options.onAuthenticationExpired();
      throw new PortfolioApiError(
        "로그인이 만료되었습니다. 다시 로그인해 주세요.",
        "authentication-expired",
        body.error?.requestId,
        response.status,
      );
    }

    throw new PortfolioApiError(
      body.error?.message ?? "데이터를 불러오지 못했습니다.",
      errorKind(response.status),
      body.error?.requestId,
      response.status,
    );
  }

  return {
    getExchangeRate(query) {
      return get("/api/exchange-rate", query);
    },
    getPrices(symbols) {
      return get("/api/prices", { symbols: symbols.join(",") });
    },
    getStocks(symbols) {
      return get("/api/stocks", { symbols: symbols.join(",") });
    },
  };
}
