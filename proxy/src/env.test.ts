import { describe, expect, it } from "vitest";

import { readEnv, readPort } from "./env.js";

describe("readPort", () => {
  it("uses the local default when PORT is absent", () => {
    expect(readPort(undefined)).toBe(8787);
  });

  it("rejects invalid ports", () => {
    expect(() => readPort("70000")).toThrow(
      "PORT must be an integer between 1 and 65535.",
    );
  });
});

describe("readEnv", () => {
  it("keeps the local proxy runnable without external credentials", () => {
    expect(readEnv({})).toEqual({ port: 8787 });
  });

  it("rejects a partially configured API", () => {
    expect(() =>
      readEnv({
        OWNER_UID: "owner",
        TOSS_CLIENT_ID: "client",
      }),
    ).toThrow(
      "OWNER_UID, TOSS_CLIENT_ID, and TOSS_CLIENT_SECRET must be configured together.",
    );
  });

  it("requires API credentials in production", () => {
    expect(() => readEnv({ NODE_ENV: "production" })).toThrow(
      "OWNER_UID, TOSS_CLIENT_ID, and TOSS_CLIENT_SECRET are required in production.",
    );
  });

  it("parses a complete API configuration with exact origins", () => {
    expect(
      readEnv({
        ALLOWED_ORIGINS:
          "https://portfolio.example.com,http://localhost:5173,https://portfolio.example.com",
        FIREBASE_PROJECT_ID: "portfolio-project",
        OWNER_UID: "owner",
        PORT: "9000",
        TOSS_CLIENT_ID: "client",
        TOSS_CLIENT_SECRET: "secret",
      }),
    ).toEqual({
      api: {
        allowedOrigins: [
          "https://portfolio.example.com",
          "http://localhost:5173",
        ],
        firebaseProjectId: "portfolio-project",
        ownerUid: "owner",
        tossBaseUrl: "https://openapi.tossinvest.com",
        tossClientId: "client",
        tossClientSecret: "secret",
      },
      port: 9000,
    });
  });

  it("requires an explicit allowed origin in production", () => {
    expect(() =>
      readEnv({
        NODE_ENV: "production",
        OWNER_UID: "owner",
        TOSS_CLIENT_ID: "client",
        TOSS_CLIENT_SECRET: "secret",
      }),
    ).toThrow("ALLOWED_ORIGINS is required in production.");
  });
});
