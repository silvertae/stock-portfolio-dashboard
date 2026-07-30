import { afterEach, describe, expect, it, vi } from "vitest";

import { TossTokenProvider } from "./token-provider.js";

function tokenResponse(accessToken: string, expiresIn = 120): Response {
  return Response.json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: expiresIn,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("TossTokenProvider", () => {
  it("reuses a token and refreshes it 60 seconds before expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse("token-1"))
      .mockResolvedValueOnce(tokenResponse("token-2"));
    const provider = new TossTokenProvider({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetch: fetcher,
    });

    await expect(provider.getToken()).resolves.toBe("token-1");
    await expect(provider.getToken()).resolves.toBe("token-1");
    expect(fetcher).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_001);

    await expect(provider.getToken()).resolves.toBe("token-2");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("merges concurrent refreshes into one token request", async () => {
    const fetcher = vi.fn().mockResolvedValue(tokenResponse("shared-token"));
    const provider = new TossTokenProvider({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetch: fetcher,
    });

    await expect(
      Promise.all([
        provider.getToken(),
        provider.getToken(),
        provider.getToken(),
      ]),
    ).resolves.toEqual(["shared-token", "shared-token", "shared-token"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("sends OAuth credentials only in the form body", async () => {
    const fetcher = vi.fn().mockResolvedValue(tokenResponse("token"));
    const provider = new TossTokenProvider({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetch: fetcher,
    });

    await provider.getToken();

    const [url, init] = fetcher.mock.calls[0] as [URL, RequestInit];
    const body = init.body as URLSearchParams;

    expect(url.pathname).toBe("/oauth2/token");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
    expect(body.get("grant_type")).toBe("client_credentials");
    expect(body.get("client_id")).toBe("client-id");
    expect(body.get("client_secret")).toBe("client-secret");
  });
});
