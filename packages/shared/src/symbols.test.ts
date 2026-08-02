import { describe, expect, it } from "vitest";

import {
  createSymbolMaster,
  parseKrxListedCompanies,
  parseNasdaqListed,
  parseOtherListed,
  searchSymbols,
  type SymbolMasterEntry,
} from "./symbols.js";

const entries: SymbolMasterEntry[] = [
  {
    currency: "KRW",
    market: "KOSPI",
    name: "삼성전자",
    symbol: "005930",
  },
  {
    currency: "USD",
    market: "NASDAQ",
    name: "Apple Inc. Common Stock",
    symbol: "AAPL",
  },
  {
    currency: "USD",
    market: "NASDAQ",
    name: "Applied Materials, Inc. Common Stock",
    symbol: "AMAT",
  },
  {
    currency: "USD",
    market: "NYSE",
    name: "Alphabetical Holdings",
    symbol: "ZZZZ",
  },
];

describe("symbol source parsers", () => {
  it("keeps valid KRX rows and filters malformed symbols and unsupported markets", () => {
    const parsed = parseKrxListedCompanies(`
      <table>
        <tr><th>회사명</th><th>시장구분</th><th>종목코드</th></tr>
        <tr><td>삼성전자</td><td>유가</td><td>005930</td></tr>
        <tr><td>코넥스테스트</td><td>코넥스</td><td>0218L0</td></tr>
        <tr><td>잘못된 코드</td><td>코스닥</td><td>ABC</td></tr>
        <tr><td>지원하지 않음</td><td>기타</td><td>123456</td></tr>
      </table>
    `);

    expect(parsed).toEqual([
      {
        currency: "KRW",
        market: "KOSPI",
        name: "삼성전자",
        symbol: "005930",
      },
      {
        currency: "KRW",
        market: "KONEX",
        name: "코넥스테스트",
        symbol: "0218L0",
      },
    ]);
  });

  it("filters Nasdaq test issues, invalid rows, and unsupported exchanges", () => {
    const nasdaq = parseNasdaqListed(
      `Symbol|Security Name|Market Category|Test Issue|ETF\nAAPL|Apple Inc.|Q|N|N\nTEST|Test Issue|Q|Y|N\nBAD/|Invalid|Q|N|N\nFile Creation Time: 08022026|\n`,
    );
    const other = parseOtherListed(
      `ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\nBRK/B|Berkshire Hathaway Inc.|N|BRK.B|N|100|N|BRK.B\nNOPE|Unsupported Exchange|X|NOPE|N|100|N|NOPE\nTEST|Test Issue|N|TEST|N|100|Y|TEST\n`,
    );

    expect(nasdaq).toEqual([
      {
        currency: "USD",
        market: "NASDAQ",
        name: "Apple Inc.",
        symbol: "AAPL",
      },
    ]);
    expect(other).toEqual([
      {
        currency: "USD",
        market: "NYSE",
        name: "Berkshire Hathaway Inc.",
        symbol: "BRK.B",
      },
    ]);
  });

  it("deduplicates and produces a stable ordered master document", () => {
    const master = createSymbolMaster(
      [entries[1]!, entries[0]!, entries[1]!],
      "2026-08-02",
    );

    expect(master).toEqual({
      generatedAt: "2026-08-02",
      symbols: [entries[0]!, entries[1]!],
    });
  });
});

describe("symbol search", () => {
  it("prioritizes exact ticker and ticker prefix before general name matches", () => {
    expect(searchSymbols(entries, "aapl").map(({ symbol }) => symbol)).toEqual([
      "AAPL",
    ]);
    expect(searchSymbols(entries, "a").map(({ symbol }) => symbol)).toEqual([
      "AAPL",
      "AMAT",
      "ZZZZ",
    ]);
  });

  it("matches Korean names, initials, and English name case-insensitively", () => {
    expect(searchSymbols(entries, "삼성").map(({ symbol }) => symbol)).toEqual([
      "005930",
    ]);
    expect(searchSymbols(entries, "ㅅㅅ").map(({ symbol }) => symbol)).toEqual([
      "005930",
    ]);
    expect(searchSymbols(entries, "APPLE").map(({ symbol }) => symbol)).toEqual(
      ["AAPL"],
    );
  });
});
