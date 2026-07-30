import { z } from "zod";

const decimalPattern = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export const decimalStringSchema = z
  .string()
  .regex(decimalPattern, "Expected a decimal string.");

const dateSchema = z.string().regex(datePattern, "Expected an ISO date.");
const dateTimeSchema = z.iso.datetime({ offset: true });

// Toss asks clients to tolerate future response enum values. These schemas
// preserve any non-empty upstream value; behavioral inputs remain strict.
const extensibleEnumSchema = z.string().min(1);

export const candleIntervalSchema = z.enum(["1m", "1d"]);
export type CandleInterval = z.infer<typeof candleIntervalSchema>;

export const symbolSchema = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9.-]+$/, "Expected a valid stock symbol.");

export const symbolsQuerySchema = z.object({
  symbols: z
    .string()
    .transform((symbols) => symbols.split(","))
    .pipe(z.array(symbolSchema).min(1).max(200)),
});
export type SymbolsQuery = z.infer<typeof symbolsQuerySchema>;

const queryBooleanSchema = z.union([
  z.boolean(),
  z.enum(["true", "false"]).transform((value) => value === "true"),
]);

export const candleQuerySchema = z.object({
  symbol: symbolSchema,
  interval: candleIntervalSchema,
  count: z.coerce.number().int().min(1).max(200).default(100),
  before: dateTimeSchema.optional(),
  adjusted: queryBooleanSchema.default(true),
});
export type CandleQuery = z.infer<typeof candleQuerySchema>;

const requestCurrencySchema = z.enum(["KRW", "USD"]);

export const exchangeRateQuerySchema = z.object({
  dateTime: dateTimeSchema.optional(),
  baseCurrency: requestCurrencySchema,
  quoteCurrency: requestCurrencySchema,
});
export type ExchangeRateQuery = z.infer<typeof exchangeRateQuerySchema>;

export const marketCountrySchema = z.enum(["KR", "US"]);
export type MarketCountry = z.infer<typeof marketCountrySchema>;

export const stockInfoSchema = z.object({
  symbol: z.string().min(1),
  name: z.string().min(1),
  englishName: z.string().min(1),
  market: extensibleEnumSchema,
  securityType: extensibleEnumSchema,
  status: extensibleEnumSchema,
  currency: extensibleEnumSchema,
  sharesOutstanding: decimalStringSchema,
});
export type StockInfo = z.infer<typeof stockInfoSchema>;

export const priceSchema = z.object({
  symbol: z.string().min(1),
  timestamp: dateTimeSchema.nullable().optional(),
  lastPrice: decimalStringSchema,
  currency: extensibleEnumSchema,
});
export type Price = z.infer<typeof priceSchema>;

export const candleSchema = z.object({
  timestamp: dateTimeSchema,
  openPrice: decimalStringSchema,
  highPrice: decimalStringSchema,
  lowPrice: decimalStringSchema,
  closePrice: decimalStringSchema,
  volume: decimalStringSchema,
  currency: extensibleEnumSchema,
});
export type Candle = z.infer<typeof candleSchema>;

export const candlePageSchema = z.object({
  candles: z.array(candleSchema),
  nextBefore: dateTimeSchema.nullable().optional(),
});
export type CandlePage = z.infer<typeof candlePageSchema>;

export const exchangeRateSchema = z.object({
  baseCurrency: extensibleEnumSchema,
  quoteCurrency: extensibleEnumSchema,
  rate: decimalStringSchema,
  midRate: decimalStringSchema,
  basisPoint: decimalStringSchema,
  rateChangeType: extensibleEnumSchema,
  validFrom: dateTimeSchema,
  validUntil: dateTimeSchema,
});
export type ExchangeRate = z.infer<typeof exchangeRateSchema>;

const marketSessionSchema = z.object({
  startTime: dateTimeSchema,
  endTime: dateTimeSchema,
});

const marketDaySchema = z.object({
  date: dateSchema,
  integrated: z
    .object({
      preMarket: marketSessionSchema.nullable().optional(),
      regularMarket: marketSessionSchema.nullable().optional(),
      afterMarket: marketSessionSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  dayMarket: marketSessionSchema.nullable().optional(),
  preMarket: marketSessionSchema.nullable().optional(),
  regularMarket: marketSessionSchema.nullable().optional(),
  afterMarket: marketSessionSchema.nullable().optional(),
});

export const marketCalendarSchema = z.object({
  today: marketDaySchema,
  previousBusinessDay: marketDaySchema,
  nextBusinessDay: marketDaySchema,
});
export type MarketCalendar = z.infer<typeof marketCalendarSchema>;

export const apiErrorSchema = z.object({
  requestId: z.string().min(1),
  code: extensibleEnumSchema,
  message: z.string(),
  data: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const errorResponseSchema = z.object({
  error: apiErrorSchema,
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

function apiResponseSchema<Result extends z.ZodType>(result: Result) {
  return z.object({ result });
}

export const stockInfoResponseSchema = apiResponseSchema(
  z.array(stockInfoSchema),
);
export const priceResponseSchema = apiResponseSchema(z.array(priceSchema));
export const candleResponseSchema = apiResponseSchema(candlePageSchema);
export const exchangeRateResponseSchema = apiResponseSchema(exchangeRateSchema);
export const marketCalendarResponseSchema =
  apiResponseSchema(marketCalendarSchema);
