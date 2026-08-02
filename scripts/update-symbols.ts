import { mkdir } from "node:fs/promises";

import {
  createSymbolMaster,
  parseKrxListedCompanies,
  parseNasdaqListed,
  parseOtherListed,
} from "../packages/shared/src/symbols.ts";

const KRX_LISTED_COMPANIES_URL =
  "https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13";
const NASDAQ_LISTED_URL =
  "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt";
const OTHER_LISTED_URL =
  "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt";
const OUTPUT_URL = new URL("../web/public/data/symbols.json", import.meta.url);

function readGeneratedAt(): string {
  const index = process.argv.indexOf("--generated-at");
  const supplied = index === -1 ? undefined : process.argv[index + 1];

  if (supplied !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(supplied)) {
    return supplied;
  }

  if (index !== -1) {
    throw new Error("--generated-at must use YYYY-MM-DD.");
  }

  return new Date().toISOString().slice(0, 10);
}

async function fetchText(
  url: string,
  encoding: string = "utf-8",
): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "stock-portfolio-dashboard symbol master updater",
    },
  });

  if (!response.ok) {
    throw new Error(
      `Failed to download ${url}: ${response.status} ${response.statusText}`,
    );
  }

  return new TextDecoder(encoding).decode(await response.arrayBuffer());
}

const [krxHtml, nasdaqListed, otherListed] = await Promise.all([
  fetchText(KRX_LISTED_COMPANIES_URL, "euc-kr"),
  fetchText(NASDAQ_LISTED_URL),
  fetchText(OTHER_LISTED_URL),
]);

const master = createSymbolMaster(
  [
    ...parseKrxListedCompanies(krxHtml),
    ...parseNasdaqListed(nasdaqListed),
    ...parseOtherListed(otherListed),
  ],
  readGeneratedAt(),
);

await mkdir(new URL("./", OUTPUT_URL), { recursive: true });
await Bun.write(OUTPUT_URL, `${JSON.stringify(master, null, 2)}\n`);
console.log(
  `Wrote ${master.symbols.length.toLocaleString("en-US")} symbols to ${OUTPUT_URL.pathname}.`,
);
