import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const sourceUrl =
  "https://openapi.tossinvest.com/openapi-docs/latest/openapi.json";
const snapshotUrl = new URL("../openapi/toss.json", import.meta.url);
const metadataUrl = new URL("../openapi/toss.meta.json", import.meta.url);

type OpenApiDocument = {
  openapi: string;
  info: {
    title: string;
    version: string;
  };
  paths: Record<string, unknown>;
  components: {
    schemas: Record<string, unknown>;
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateDocument(value: unknown): OpenApiDocument {
  if (
    !isRecord(value) ||
    typeof value.openapi !== "string" ||
    !value.openapi.startsWith("3.1.") ||
    !isRecord(value.info) ||
    value.info.title !== "토스증권 Open API" ||
    typeof value.info.version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(value.info.version) ||
    !isRecord(value.paths) ||
    Object.keys(value.paths).length === 0 ||
    !isRecord(value.components) ||
    !isRecord(value.components.schemas) ||
    Object.keys(value.components.schemas).length === 0
  ) {
    throw new Error(
      "Downloaded document is not the expected Toss OpenAPI 3.1 spec.",
    );
  }

  return value as OpenApiDocument;
}

const response = await fetch(sourceUrl);

if (!response.ok) {
  throw new Error(
    `Failed to download Toss OpenAPI spec: ${response.status} ${response.statusText}`,
  );
}

const document = validateDocument(await response.json());
const snapshot = `${JSON.stringify(document, null, 2)}\n`;
const sha256 = createHash("sha256").update(snapshot).digest("hex");
const metadata = {
  apiVersion: document.info.version,
  openapiVersion: document.openapi,
  retrievedAt: new Date().toISOString(),
  sha256,
  source: sourceUrl,
};

const snapshotPath = fileURLToPath(snapshotUrl);
const metadataPath = fileURLToPath(metadataUrl);

await mkdir(dirname(snapshotPath), { recursive: true });
await writeFile(snapshotPath, snapshot, "utf8");
await writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");

console.log(
  `Saved Toss OpenAPI ${metadata.apiVersion} (${metadata.sha256.slice(0, 12)})`,
);
