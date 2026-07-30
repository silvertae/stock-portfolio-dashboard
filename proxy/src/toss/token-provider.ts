import { toTossUpstreamError } from "./errors.js";
import { TossRateLimiter } from "./rate-limiter.js";
import { fetchWithTimeout } from "./time.js";

export interface AccessTokenProvider {
  getToken(signal?: AbortSignal): Promise<string>;
  invalidate(expectedToken?: string): void;
}

type TossTokenProviderOptions = {
  baseUrl?: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
  limiter?: TossRateLimiter;
  now?: () => number;
  refreshLeewayMs?: number;
  timeoutMs?: number;
};

type CachedToken = {
  accessToken: string;
  expiresAt: number;
};

export class TossTokenProvider implements AccessTokenProvider {
  readonly #baseUrl: string;
  readonly #clientId: string;
  readonly #clientSecret: string;
  readonly #fetch: typeof fetch;
  readonly #limiter: TossRateLimiter;
  readonly #now: () => number;
  readonly #refreshLeewayMs: number;
  readonly #timeoutMs: number;
  #cachedToken: CachedToken | undefined;
  #refreshPromise: Promise<string> | undefined;

  constructor(options: TossTokenProviderOptions) {
    this.#baseUrl = options.baseUrl ?? "https://openapi.tossinvest.com";
    this.#clientId = options.clientId;
    this.#clientSecret = options.clientSecret;
    this.#fetch = options.fetch ?? fetch;
    this.#limiter = options.limiter ?? new TossRateLimiter();
    this.#now = options.now ?? Date.now;
    this.#refreshLeewayMs = options.refreshLeewayMs ?? 60_000;
    this.#timeoutMs = options.timeoutMs ?? 5_000;
  }

  async getToken(signal?: AbortSignal): Promise<string> {
    if (
      this.#cachedToken &&
      this.#now() < this.#cachedToken.expiresAt - this.#refreshLeewayMs
    ) {
      return this.#cachedToken.accessToken;
    }

    if (this.#refreshPromise) {
      return this.#refreshPromise;
    }

    const refreshPromise = this.#issueToken(signal);
    this.#refreshPromise = refreshPromise;

    try {
      return await refreshPromise;
    } finally {
      if (this.#refreshPromise === refreshPromise) {
        this.#refreshPromise = undefined;
      }
    }
  }

  invalidate(expectedToken?: string): void {
    if (
      expectedToken === undefined ||
      this.#cachedToken?.accessToken === expectedToken
    ) {
      this.#cachedToken = undefined;
    }
  }

  async #issueToken(signal?: AbortSignal): Promise<string> {
    await this.#limiter.acquire("AUTH", signal);

    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.#clientId,
      client_secret: this.#clientSecret,
    });
    const response = await fetchWithTimeout(
      this.#fetch,
      new URL("/oauth2/token", this.#baseUrl),
      {
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        method: "POST",
        redirect: "error",
        signal,
      },
      this.#timeoutMs,
    );

    this.#limiter.observe("AUTH", response.headers);

    if (!response.ok) {
      throw await toTossUpstreamError(response);
    }

    const value = (await response.json()) as unknown;

    if (
      typeof value !== "object" ||
      value === null ||
      !("access_token" in value) ||
      typeof value.access_token !== "string" ||
      value.access_token === "" ||
      !("token_type" in value) ||
      value.token_type !== "Bearer" ||
      !("expires_in" in value) ||
      typeof value.expires_in !== "number" ||
      !Number.isInteger(value.expires_in) ||
      value.expires_in <= 0
    ) {
      throw new Error("Toss OAuth response has an invalid shape.");
    }

    this.#cachedToken = {
      accessToken: value.access_token,
      expiresAt: this.#now() + value.expires_in * 1_000,
    };

    return value.access_token;
  }
}
