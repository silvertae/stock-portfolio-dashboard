import { describe, expect, it } from "vitest";

import {
  candleQuerySchema,
  candleIntervalSchema,
  candleResponseSchema,
  errorResponseSchema,
  exchangeRateResponseSchema,
  marketCalendarResponseSchema,
  priceResponseSchema,
  stockInfoResponseSchema,
  symbolsQuerySchema,
} from "./toss.js";

describe("Toss response contracts", () => {
  it("parses the narrowed response fixtures", () => {
    const stockResponse = stockInfoResponseSchema.parse({
      result: [
        {
          symbol: "005930",
          name: "삼성전자",
          englishName: "Samsung Electronics",
          market: "KOSPI",
          securityType: "STOCK",
          status: "ACTIVE",
          currency: "KRW",
          sharesOutstanding: "5919637922",
          isinCode: "KR7005930003",
        },
      ],
    });
    const priceResponse = priceResponseSchema.parse({
      result: [
        {
          symbol: "AAPL",
          timestamp: "2026-03-25T22:30:00.456+09:00",
          lastPrice: "185.70",
          currency: "USD",
        },
      ],
    });
    const candleResponse = candleResponseSchema.parse({
      result: {
        candles: [
          {
            timestamp: "2026-03-25T09:00:00+09:00",
            openPrice: "71600",
            highPrice: "72300",
            lowPrice: "71500",
            closePrice: "72000",
            volume: "3521000",
            currency: "KRW",
          },
        ],
        nextBefore: null,
      },
    });
    const exchangeResponse = exchangeRateResponseSchema.parse({
      result: {
        baseCurrency: "USD",
        quoteCurrency: "KRW",
        rate: "1380.5",
        midRate: "1375",
        basisPoint: "40",
        rateChangeType: "UP",
        validFrom: "2026-03-25T09:30:00+09:00",
        validUntil: "2026-03-25T09:31:00+09:00",
      },
    });
    const calendarResponse = marketCalendarResponseSchema.parse({
      result: {
        today: {
          date: "2026-03-25",
          regularMarket: {
            startTime: "2026-03-25T22:30:00+09:00",
            endTime: "2026-03-26T05:00:00+09:00",
          },
        },
        previousBusinessDay: { date: "2026-03-24" },
        nextBusinessDay: { date: "2026-03-26" },
      },
    });

    expect(stockResponse.result[0]).not.toHaveProperty("isinCode");
    expect(priceResponse.result[0]?.lastPrice).toBe("185.70");
    expect(candleResponse.result.candles).toHaveLength(1);
    expect(exchangeResponse.result.rate).toBe("1380.5");
    expect(calendarResponse.result.today.date).toBe("2026-03-25");
  });

  it.each([
    ["stock", stockInfoResponseSchema, { result: [{ symbol: "AAPL" }] }],
    [
      "price",
      priceResponseSchema,
      {
        result: [{ symbol: "AAPL", lastPrice: 185.7, currency: "USD" }],
      },
    ],
    [
      "candle",
      candleResponseSchema,
      {
        result: {
          candles: [
            {
              timestamp: "2026-03-25T09:00:00+09:00",
              openPrice: "not-a-decimal",
              highPrice: "2",
              lowPrice: "1",
              closePrice: "2",
              volume: "10",
              currency: "USD",
            },
          ],
        },
      },
    ],
  ])("rejects an invalid %s fixture", (_name, schema, fixture) => {
    expect(() => schema.parse(fixture)).toThrow();
  });

  it("rejects an unknown candle interval", () => {
    expect(candleIntervalSchema.safeParse("1w").success).toBe(false);
  });

  it("preserves future response enum values and error codes", () => {
    const stockResponse = stockInfoResponseSchema.parse({
      result: [
        {
          symbol: "FUTURE",
          name: "미래 종목",
          englishName: "Future Security",
          market: "FUTURE_MARKET",
          securityType: "FUTURE_SECURITY",
          status: "PAUSED",
          currency: "EUR",
          sharesOutstanding: "100",
        },
      ],
    });
    const errorResponse = errorResponseSchema.parse({
      error: {
        requestId: "request-1",
        code: "future-error-code",
        message: "",
      },
    });

    expect(stockResponse.result[0]?.market).toBe("FUTURE_MARKET");
    expect(errorResponse.error.code).toBe("future-error-code");
  });
});

describe("Toss proxy request contracts", () => {
  it("normalizes symbol and candle query values", () => {
    expect(symbolsQuerySchema.parse({ symbols: "005930,AAPL" })).toEqual({
      symbols: ["005930", "AAPL"],
    });
    expect(
      candleQuerySchema.parse({
        symbol: "AAPL",
        interval: "1d",
        count: "20",
        adjusted: "false",
      }),
    ).toEqual({
      symbol: "AAPL",
      interval: "1d",
      count: 20,
      adjusted: false,
    });
  });

  it("rejects malformed or excessive symbols", () => {
    expect(
      symbolsQuerySchema.safeParse({ symbols: "AAPL,$INVALID" }).success,
    ).toBe(false);
    expect(
      symbolsQuerySchema.safeParse({
        symbols: Array.from({ length: 201 }, (_, index) => `S${index}`).join(
          ",",
        ),
      }).success,
    ).toBe(false);
  });
});
