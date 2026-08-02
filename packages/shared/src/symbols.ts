import { z } from "zod";

const US_SYMBOL_PATTERN = /^[A-Z0-9.-]+$/;
const KRX_SYMBOL_PATTERN = /^[0-9A-Z]{6}$/;
const HANGUL_INITIALS = [
  "ㄱ",
  "ㄲ",
  "ㄴ",
  "ㄷ",
  "ㄸ",
  "ㄹ",
  "ㅁ",
  "ㅂ",
  "ㅃ",
  "ㅅ",
  "ㅆ",
  "ㅇ",
  "ㅈ",
  "ㅉ",
  "ㅊ",
  "ㅋ",
  "ㅌ",
  "ㅍ",
  "ㅎ",
] as const;

const KRX_MARKETS = new Map<string, string>([
  ["유가", "KOSPI"],
  ["유가증권", "KOSPI"],
  ["유가증권시장", "KOSPI"],
  ["코스닥", "KOSDAQ"],
  ["코스닥시장", "KOSDAQ"],
  ["코넥스", "KONEX"],
  ["코넥스시장", "KONEX"],
]);

const OTHER_LISTED_MARKETS = new Map<string, string>([
  ["A", "NYSE American"],
  ["N", "NYSE"],
  ["P", "NYSE Arca"],
  ["V", "IEX"],
  ["Z", "Cboe BZX"],
]);

export const symbolMasterEntrySchema = z
  .object({
    currency: z.enum(["KRW", "USD"]),
    englishName: z.string().min(1).optional(),
    market: z.string().min(1),
    name: z.string().min(1),
    symbol: z.string().regex(US_SYMBOL_PATTERN),
  })
  .strict();
export type SymbolMasterEntry = z.infer<typeof symbolMasterEntrySchema>;

export const symbolMasterSchema = z
  .object({
    generatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    symbols: z.array(symbolMasterEntrySchema),
  })
  .strict();
export type SymbolMaster = z.infer<typeof symbolMasterSchema>;

function compactWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    );
}

function htmlTableRows(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...(row[1] ?? "").matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(
      (cell) => compactWhitespace(decodeHtml(cell[1] ?? "")),
    ),
  );
}

function toUpperSymbol(value: string): string {
  return compactWhitespace(value).toUpperCase();
}

function createEntry(entry: SymbolMasterEntry): SymbolMasterEntry {
  return symbolMasterEntrySchema.parse(entry);
}

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

function compareEntries(
  left: SymbolMasterEntry,
  right: SymbolMasterEntry,
): number {
  return (
    compareText(left.symbol, right.symbol) ||
    compareText(left.market, right.market) ||
    compareText(left.name, right.name)
  );
}

/** Parses KRX's EUC-KR decoded listed-corporation HTML download. */
export function parseKrxListedCompanies(html: string): SymbolMasterEntry[] {
  const entries: SymbolMasterEntry[] = [];

  for (const row of htmlTableRows(html)) {
    const name = row[0];
    const marketLabel = row[1];
    const symbol = row[2];

    if (
      name === undefined ||
      marketLabel === undefined ||
      symbol === undefined
    ) {
      continue;
    }

    const market = KRX_MARKETS.get(compactWhitespace(marketLabel));
    const normalizedSymbol = toUpperSymbol(symbol);

    if (
      market === undefined ||
      !KRX_SYMBOL_PATTERN.test(normalizedSymbol) ||
      compactWhitespace(name) === ""
    ) {
      continue;
    }

    entries.push(
      createEntry({
        currency: "KRW",
        market,
        name: compactWhitespace(name),
        symbol: normalizedSymbol,
      }),
    );
  }

  return entries;
}

function pipeRows(source: string): Array<Record<string, string>> {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const headerLine = lines.shift();

  if (headerLine === undefined) {
    return [];
  }

  const headers = headerLine.split("|").map(compactWhitespace);

  return lines.flatMap((line) => {
    const values = line.split("|").map(compactWhitespace);

    if (
      values[0]?.startsWith("File Creation Time") ||
      values.length < headers.length
    ) {
      return [];
    }

    return [
      Object.fromEntries(
        headers.map((header, index) => [header, values[index] ?? ""]),
      ),
    ];
  });
}

/** Parses Nasdaq Trader's nasdaqlisted.txt directory. */
export function parseNasdaqListed(source: string): SymbolMasterEntry[] {
  return pipeRows(source).flatMap((row) => {
    const symbol = toUpperSymbol(row.Symbol ?? "");
    const name = compactWhitespace(row["Security Name"] ?? "");

    if (
      row["Test Issue"] !== "N" ||
      !US_SYMBOL_PATTERN.test(symbol) ||
      name === ""
    ) {
      return [];
    }

    return [
      createEntry({
        currency: "USD",
        market: "NASDAQ",
        name,
        symbol,
      }),
    ];
  });
}

/** Parses Nasdaq Trader's otherlisted.txt directory. */
export function parseOtherListed(source: string): SymbolMasterEntry[] {
  return pipeRows(source).flatMap((row) => {
    const market = OTHER_LISTED_MARKETS.get(row.Exchange ?? "");
    const sourceSymbol = [
      row["CQS Symbol"],
      row["NASDAQ Symbol"],
      row["ACT Symbol"],
    ].find((value) => compactWhitespace(value ?? "") !== "");
    const symbol = toUpperSymbol(sourceSymbol ?? "");
    const name = compactWhitespace(row["Security Name"] ?? "");

    if (
      market === undefined ||
      row["Test Issue"] !== "N" ||
      !US_SYMBOL_PATTERN.test(symbol) ||
      name === ""
    ) {
      return [];
    }

    return [
      createEntry({
        currency: "USD",
        market,
        name,
        symbol,
      }),
    ];
  });
}

/** Deduplicates by ticker and orders output without locale-dependent sorting. */
export function createSymbolMaster(
  entries: readonly SymbolMasterEntry[],
  generatedAt: string,
): SymbolMaster {
  const deduplicated = new Map<string, SymbolMasterEntry>();

  for (const entry of entries) {
    const current = deduplicated.get(entry.symbol);

    if (current === undefined || compareEntries(entry, current) < 0) {
      deduplicated.set(entry.symbol, entry);
    }
  }

  return symbolMasterSchema.parse({
    generatedAt,
    symbols: [...deduplicated.values()].sort(compareEntries),
  });
}

export function hangulInitials(value: string): string {
  return [...value]
    .map((character) => {
      const offset = character.codePointAt(0)! - 0xac00;

      if (offset < 0 || offset > 11_171) {
        return character;
      }

      return HANGUL_INITIALS[Math.floor(offset / 588)] as string;
    })
    .join("");
}

function normalizeSearch(value: string): string {
  return compactWhitespace(value).toLocaleLowerCase("ko-KR");
}

function isInitialSearch(value: string): boolean {
  return /^[ㄱ-ㅎ]+$/.test(value);
}

type RankedEntry = {
  entry: SymbolMasterEntry;
  rank: number;
};

function searchRank(
  entry: SymbolMasterEntry,
  query: string,
): number | undefined {
  const symbol = entry.symbol.toLowerCase();
  const names = [entry.name, entry.englishName]
    .filter((name): name is string => name !== undefined)
    .map(normalizeSearch);

  if (symbol === query) {
    return 0;
  }

  if (symbol.startsWith(query)) {
    return 1;
  }

  if (names.some((name) => name.startsWith(query))) {
    return 2;
  }

  if (
    isInitialSearch(query) &&
    names.some((name) => hangulInitials(name).startsWith(query))
  ) {
    return 3;
  }

  if (names.some((name) => name.includes(query))) {
    return 4;
  }

  if (
    isInitialSearch(query) &&
    names.some((name) => hangulInitials(name).includes(query))
  ) {
    return 5;
  }

  return undefined;
}

/** Finds symbols with exact/prefix ticker matches before name substring matches. */
export function searchSymbols(
  entries: readonly SymbolMasterEntry[],
  value: string,
  limit = 12,
): SymbolMasterEntry[] {
  const query = normalizeSearch(value);

  if (query === "" || limit < 1) {
    return [];
  }

  const ranked: RankedEntry[] = [];

  for (const entry of entries) {
    const rank = searchRank(entry, query);

    if (rank !== undefined) {
      ranked.push({ entry, rank });
    }
  }

  return ranked
    .sort(
      (left, right) =>
        left.rank - right.rank || compareEntries(left.entry, right.entry),
    )
    .slice(0, limit)
    .map(({ entry }) => entry);
}
