import { HEALTH_RESPONSE } from "@stock-portfolio/shared";
import {
  exchangeRateQuerySchema,
  exchangeRateResponseSchema,
  priceResponseSchema,
  stockInfoResponseSchema,
  symbolSchema,
} from "@stock-portfolio/shared/contracts";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z, ZodError } from "zod";

import type { IdTokenVerifier } from "./auth/firebase.js";
import { BoundedTtlCache } from "./cache.js";
import {
  TossTimeBudgetError,
  TossTimeoutError,
  TossUpstreamError,
  type TossRequestOptions,
} from "./toss/index.js";

const STOCK_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const PRICE_CACHE_TTL_MS = 30_000;
const EXCHANGE_RATE_CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 250;

const symbolsRequestSchema = z
  .object({
    symbols: z
      .string()
      .min(1)
      .transform((value) => value.split(","))
      .pipe(z.array(symbolSchema).min(1).max(200))
      .transform((symbols) => [
        ...new Set(symbols.map((symbol) => symbol.toUpperCase())),
      ]),
  })
  .strict();

const exchangeRateRequestSchema = exchangeRateQuerySchema.strict();

type InternalErrorCode =
  | "email-not-verified"
  | "forbidden"
  | "internal-error"
  | "invalid-request"
  | "invalid-upstream-response"
  | "unauthorized"
  | "upstream-error"
  | "upstream-not-found"
  | "upstream-rate-limited"
  | "upstream-timeout";

type InternalErrorResponse = {
  error: {
    code: InternalErrorCode;
    message: string;
    requestId: string;
  };
};

export interface TossRequester {
  request(
    path: string,
    options: TossRequestOptions,
  ): Promise<{ data: unknown }>;
}

export type ApiCaches = {
  exchangeRates: BoundedTtlCache<unknown>;
  prices: BoundedTtlCache<unknown>;
  stocks: BoundedTtlCache<unknown>;
};

export type ApiDependencies = {
  allowedOrigins: string[];
  caches?: ApiCaches;
  ownerUid: string;
  tokenVerifier: IdTokenVerifier;
  tossClient: TossRequester;
};

export function createApiCaches(now: () => number = Date.now): ApiCaches {
  return {
    exchangeRates: new BoundedTtlCache(
      CACHE_MAX_ENTRIES,
      EXCHANGE_RATE_CACHE_TTL_MS,
      now,
    ),
    prices: new BoundedTtlCache(CACHE_MAX_ENTRIES, PRICE_CACHE_TTL_MS, now),
    stocks: new BoundedTtlCache(CACHE_MAX_ENTRIES, STOCK_CACHE_TTL_MS, now),
  };
}

function requestId(context: Context): string {
  return context.req.header("X-Request-Id") ?? crypto.randomUUID();
}

function errorResponse(
  context: Context,
  status: 400 | 401 | 403 | 404 | 500 | 502 | 503 | 504,
  code: InternalErrorCode,
  message: string,
  upstreamRequestId?: string,
) {
  return context.json<InternalErrorResponse>(
    {
      error: {
        code,
        message,
        requestId: upstreamRequestId ?? requestId(context),
      },
    },
    status,
  );
}

function readSingleValueQuery(
  context: Context,
): Record<string, string> | undefined {
  const entries = Object.entries(context.req.queries());

  if (entries.some(([, values]) => values.length !== 1)) {
    return undefined;
  }

  return Object.fromEntries(
    entries.map(([key, values]) => [key, values[0] as string]),
  );
}

function mapError(context: Context, error: unknown) {
  if (error instanceof ZodError) {
    return errorResponse(
      context,
      502,
      "invalid-upstream-response",
      "The market data provider returned an invalid response.",
    );
  }

  if (
    error instanceof TossTimeoutError ||
    error instanceof TossTimeBudgetError
  ) {
    return errorResponse(
      context,
      504,
      "upstream-timeout",
      "The market data provider did not respond in time.",
    );
  }

  if (error instanceof TossUpstreamError) {
    const upstreamRequestId = error.requestId ?? error.headerRequestId;

    if (error.status === 404) {
      return errorResponse(
        context,
        404,
        "upstream-not-found",
        "The requested market data was not found.",
        upstreamRequestId,
      );
    }

    if (error.status === 429) {
      return errorResponse(
        context,
        503,
        "upstream-rate-limited",
        "The market data provider is temporarily busy.",
        upstreamRequestId,
      );
    }

    return errorResponse(
      context,
      502,
      "upstream-error",
      "The market data provider request failed.",
      upstreamRequestId,
    );
  }

  return errorResponse(
    context,
    500,
    "internal-error",
    "An unexpected error occurred.",
  );
}

function installApiRoutes(app: Hono, dependencies: ApiDependencies): void {
  const caches = dependencies.caches ?? createApiCaches();

  app.use(
    "/api/*",
    cors({
      allowHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
      allowMethods: ["GET", "OPTIONS"],
      maxAge: 600,
      origin: dependencies.allowedOrigins,
    }),
  );

  app.use("/api/*", async (context, next) => {
    const authorization = context.req.header("Authorization");
    const bearerMatch = authorization?.match(/^Bearer\s+(\S+)$/i);

    if (bearerMatch == null) {
      return errorResponse(
        context,
        401,
        "unauthorized",
        "A valid Firebase ID token is required.",
      );
    }

    let verifiedToken;

    try {
      verifiedToken = await dependencies.tokenVerifier.verifyIdToken(
        bearerMatch[1] as string,
      );
    } catch {
      return errorResponse(
        context,
        401,
        "unauthorized",
        "A valid Firebase ID token is required.",
      );
    }

    if (!verifiedToken.emailVerified) {
      return errorResponse(
        context,
        403,
        "email-not-verified",
        "A verified email is required.",
      );
    }

    if (verifiedToken.uid !== dependencies.ownerUid) {
      return errorResponse(
        context,
        403,
        "forbidden",
        "This account cannot access the portfolio.",
      );
    }

    await next();
  });

  app.get("/api/stocks", async (context) => {
    const query = readSingleValueQuery(context);
    const parsed = symbolsRequestSchema.safeParse(query);

    if (!parsed.success) {
      return errorResponse(
        context,
        400,
        "invalid-request",
        "The symbols query is invalid.",
      );
    }

    const cacheKey = parsed.data.symbols.join(",");
    const cached = caches.stocks.get(cacheKey);

    if (cached !== undefined) {
      return context.json(cached);
    }

    try {
      const response = await dependencies.tossClient.request("/api/v1/stocks", {
        group: "STOCK",
        method: "GET",
        query: { symbols: cacheKey },
      });
      const data = stockInfoResponseSchema.parse(response.data);
      caches.stocks.set(cacheKey, data);
      return context.json(data);
    } catch (error) {
      return mapError(context, error);
    }
  });

  app.get("/api/prices", async (context) => {
    const query = readSingleValueQuery(context);
    const parsed = symbolsRequestSchema.safeParse(query);

    if (!parsed.success) {
      return errorResponse(
        context,
        400,
        "invalid-request",
        "The symbols query is invalid.",
      );
    }

    const cacheKey = parsed.data.symbols.join(",");
    const cached = caches.prices.get(cacheKey);

    if (cached !== undefined) {
      return context.json(cached);
    }

    try {
      const response = await dependencies.tossClient.request("/api/v1/prices", {
        group: "MARKET_DATA",
        method: "GET",
        query: { symbols: cacheKey },
      });
      const data = priceResponseSchema.parse(response.data);
      caches.prices.set(cacheKey, data);
      return context.json(data);
    } catch (error) {
      return mapError(context, error);
    }
  });

  app.get("/api/exchange-rate", async (context) => {
    const query = readSingleValueQuery(context);
    const parsed = exchangeRateRequestSchema.safeParse(query);

    if (!parsed.success) {
      return errorResponse(
        context,
        400,
        "invalid-request",
        "The exchange-rate query is invalid.",
      );
    }

    const cacheKey = [
      parsed.data.baseCurrency,
      parsed.data.quoteCurrency,
      parsed.data.dateTime ?? "",
    ].join(":");
    const cached = caches.exchangeRates.get(cacheKey);

    if (cached !== undefined) {
      return context.json(cached);
    }

    try {
      const response = await dependencies.tossClient.request(
        "/api/v1/exchange-rate",
        {
          group: "MARKET_INFO",
          method: "GET",
          query: {
            baseCurrency: parsed.data.baseCurrency,
            dateTime: parsed.data.dateTime,
            quoteCurrency: parsed.data.quoteCurrency,
          },
        },
      );
      const data = exchangeRateResponseSchema.parse(response.data);
      caches.exchangeRates.set(cacheKey, data);
      return context.json(data);
    } catch (error) {
      return mapError(context, error);
    }
  });

  app.onError((error, context) => mapError(context, error));
}

export function createApp(dependencies?: ApiDependencies): Hono {
  const app = new Hono();

  app.get("/healthz", (context) => context.json(HEALTH_RESPONSE));

  if (dependencies !== undefined) {
    installApiRoutes(app, dependencies);
  }

  return app;
}

export const app = createApp();
