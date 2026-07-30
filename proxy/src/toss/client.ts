import { toTossUpstreamError, TossUpstreamError } from "./errors.js";
import { TossRateLimiter, type TossRateLimitGroup } from "./rate-limiter.js";
import {
  type AccessTokenProvider,
  TossTokenProvider,
} from "./token-provider.js";
import {
  createTimeoutScope,
  fetchWithTimeout,
  sleep,
  TossTimeBudgetError,
  TossTimeoutError,
} from "./time.js";

type TossHttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type TossRequestOptions = {
  body?: BodyInit;
  group: TossRateLimitGroup;
  headers?: HeadersInit;
  method?: TossHttpMethod;
  query?: Record<string, boolean | number | string | undefined>;
  signal?: AbortSignal;
};

export type TossClientResponse<Data = unknown> = {
  data: Data;
  headers: Headers;
  status: number;
};

export type TossClientLogEvent = {
  attempt: number;
  delayMs: number;
  event: "retry";
  path: string;
  status?: number;
};

type TossClientOptions = {
  baseDelayMs?: number;
  baseUrl?: string;
  fetch?: typeof fetch;
  limiter?: TossRateLimiter;
  logger?: (event: TossClientLogEvent) => void;
  maxAttempts?: number;
  maxDelayMs?: number;
  now?: () => number;
  random?: () => number;
  requestTimeoutMs?: number;
  sleep?: typeof sleep;
  timeBudgetMs?: number;
  tokenProvider: AccessTokenProvider;
};

export class TossClient {
  readonly #baseDelayMs: number;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #limiter: TossRateLimiter;
  readonly #logger: ((event: TossClientLogEvent) => void) | undefined;
  readonly #maxAttempts: number;
  readonly #maxDelayMs: number;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #requestTimeoutMs: number;
  readonly #sleep: typeof sleep;
  readonly #timeBudgetMs: number;
  readonly #tokenProvider: AccessTokenProvider;

  constructor(options: TossClientOptions) {
    this.#baseDelayMs = options.baseDelayMs ?? 200;
    this.#baseUrl = options.baseUrl ?? "https://openapi.tossinvest.com";
    this.#fetch = options.fetch ?? fetch;
    this.#limiter = options.limiter ?? new TossRateLimiter();
    this.#logger = options.logger;
    this.#maxAttempts = options.maxAttempts ?? 3;
    this.#maxDelayMs = options.maxDelayMs ?? 2_000;
    this.#now = options.now ?? Date.now;
    this.#random = options.random ?? Math.random;
    this.#requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
    this.#sleep = options.sleep ?? sleep;
    this.#timeBudgetMs = options.timeBudgetMs ?? 10_000;
    this.#tokenProvider = options.tokenProvider;
  }

  async request<Data = unknown>(
    path: string,
    options: TossRequestOptions,
  ): Promise<TossClientResponse<Data>> {
    const budget = createTimeoutScope(
      options.signal,
      this.#timeBudgetMs,
      () => new TossTimeBudgetError(this.#timeBudgetMs),
    );

    try {
      return await this.#requestWithinBudget<Data>(
        path,
        options,
        budget.signal,
      );
    } finally {
      budget.dispose();
    }
  }

  async #requestWithinBudget<Data>(
    path: string,
    options: TossRequestOptions,
    signal: AbortSignal,
  ): Promise<TossClientResponse<Data>> {
    const method = options.method ?? "GET";
    const maxAttempts = method === "GET" ? this.#maxAttempts : 1;
    const deadline = this.#now() + this.#timeBudgetMs;
    const url = this.#url(path, options.query);
    let token = await this.#tokenProvider.getToken(signal);
    let recoveredFromUnauthorized = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await this.#limiter.acquire(options.group, signal);

      const remainingMs = deadline - this.#now();

      if (remainingMs <= 0) {
        throw new TossTimeBudgetError(this.#timeBudgetMs);
      }

      const headers = new Headers(options.headers);
      headers.set("Authorization", `Bearer ${token}`);

      let response: Response;

      try {
        response = await fetchWithTimeout(
          this.#fetch,
          url,
          {
            body: options.body,
            headers,
            method,
            redirect: "error",
            signal,
          },
          Math.min(this.#requestTimeoutMs, remainingMs),
        );
      } catch (error) {
        if (
          method !== "GET" ||
          attempt === maxAttempts ||
          !isTransientFetchError(error)
        ) {
          throw error;
        }

        await this.#waitBeforeRetry(
          path,
          attempt,
          deadline,
          error,
          undefined,
          signal,
        );
        continue;
      }

      this.#limiter.observe(options.group, response.headers);

      if (response.ok) {
        return {
          data: (await readSuccessBody(response)) as Data,
          headers: response.headers,
          status: response.status,
        };
      }

      const error = await toTossUpstreamError(response);

      if (
        method === "GET" &&
        response.status === 401 &&
        !recoveredFromUnauthorized &&
        attempt < maxAttempts
      ) {
        this.#tokenProvider.invalidate(token);
        token = await this.#tokenProvider.getToken(signal);
        recoveredFromUnauthorized = true;
        continue;
      }

      if (
        method === "GET" &&
        attempt < maxAttempts &&
        (response.status === 429 || response.status >= 500)
      ) {
        await this.#waitBeforeRetry(
          path,
          attempt,
          deadline,
          error,
          response.headers,
          signal,
        );
        continue;
      }

      throw error;
    }

    throw new Error("Toss request exhausted attempts unexpectedly.");
  }

  #url(path: string, query: TossRequestOptions["query"]): URL {
    const url = new URL(path, this.#baseUrl);
    const baseUrl = new URL(this.#baseUrl);

    if (url.origin !== baseUrl.origin) {
      throw new Error(
        "Toss request URL must use the configured upstream origin.",
      );
    }

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }

    return url;
  }

  async #waitBeforeRetry(
    path: string,
    attempt: number,
    deadline: number,
    cause: unknown,
    headers: Headers | undefined,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const retryAfterMs = parseRetryAfter(
      headers?.get("Retry-After"),
      this.#now,
    );
    const exponentialMs = Math.min(
      this.#maxDelayMs,
      this.#baseDelayMs * 2 ** (attempt - 1),
    );
    const jitteredMs = Math.min(
      this.#maxDelayMs,
      Math.round(exponentialMs * (0.5 + this.#random())),
    );
    const delayMs = retryAfterMs ?? jitteredMs;
    const remainingMs = deadline - this.#now();

    if (delayMs >= remainingMs) {
      throw new TossTimeBudgetError(this.#timeBudgetMs, { cause });
    }

    this.#logger?.({
      attempt,
      delayMs,
      event: "retry",
      path,
      status: cause instanceof TossUpstreamError ? cause.status : undefined,
    });
    await this.#sleep(delayMs, signal);
  }
}

async function readSuccessBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const contentType = response.headers.get("content-type");
  return contentType?.includes("json") ? response.json() : response.text();
}

function isTransientFetchError(error: unknown): boolean {
  return error instanceof TypeError || error instanceof TossTimeoutError;
}

function parseRetryAfter(
  value: string | null | undefined,
  now: () => number,
): number | undefined {
  if (value === undefined || value === null || value.trim() === "") {
    return undefined;
  }

  const seconds = Number(value);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1_000;
  }

  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now());
}

type CreateTossClientOptions = Omit<
  TossClientOptions,
  "limiter" | "tokenProvider"
> & {
  clientId: string;
  clientSecret: string;
  tokenTimeoutMs?: number;
};

export function createTossClient(options: CreateTossClientOptions): TossClient {
  const { clientId, clientSecret, tokenTimeoutMs, ...clientOptions } = options;
  const limiter = new TossRateLimiter();
  const tokenProvider = new TossTokenProvider({
    baseUrl: clientOptions.baseUrl,
    clientId,
    clientSecret,
    fetch: clientOptions.fetch,
    limiter,
    now: clientOptions.now,
    timeoutMs: tokenTimeoutMs,
  });

  return new TossClient({
    ...clientOptions,
    limiter,
    tokenProvider,
  });
}
