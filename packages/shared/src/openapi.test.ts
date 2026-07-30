import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

type SnapshotMetadata = {
  apiVersion: string;
  openapiVersion: string;
  sha256: string;
  source: string;
};

describe("committed Toss OpenAPI snapshot", () => {
  it("matches its version and SHA-256 metadata", async () => {
    const snapshot = await readFile(
      new URL("../openapi/toss.json", import.meta.url),
      "utf8",
    );
    const metadata = JSON.parse(
      await readFile(
        new URL("../openapi/toss.meta.json", import.meta.url),
        "utf8",
      ),
    ) as SnapshotMetadata;
    const document = JSON.parse(snapshot) as {
      openapi: string;
      info: { version: string };
    };

    expect(document.openapi).toBe(metadata.openapiVersion);
    expect(document.info.version).toBe(metadata.apiVersion);
    expect(createHash("sha256").update(snapshot).digest("hex")).toBe(
      metadata.sha256,
    );
    expect(metadata.source).toBe(
      "https://openapi.tossinvest.com/openapi-docs/latest/openapi.json",
    );
  });
});
