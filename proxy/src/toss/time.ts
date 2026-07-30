export class TossTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Toss request timed out after ${timeoutMs}ms.`);
    this.name = "TossTimeoutError";
  }
}

export class TossTimeBudgetError extends Error {
  constructor(
    readonly budgetMs: number,
    options?: ErrorOptions,
  ) {
    super(`Toss request exceeded its ${budgetMs}ms time budget.`, options);
    this.name = "TossTimeBudgetError";
  }
}

function abortReason(signal: AbortSignal): unknown {
  return (
    signal.reason ??
    new DOMException("The operation was aborted.", "AbortError")
  );
}

export function createTimeoutScope(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
  timeoutError: () => Error,
) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(abortReason(parentSignal!));

  if (parentSignal?.aborted) {
    onAbort();
  } else {
    parentSignal?.addEventListener("abort", onAbort, { once: true });
  }

  const timeout = setTimeout(() => {
    controller.abort(timeoutError());
  }, timeoutMs);

  return {
    dispose() {
      clearTimeout(timeout);
      parentSignal?.removeEventListener("abort", onAbort);
    },
    signal: controller.signal,
  };
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(abortReason(signal));
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timeout);
      reject(abortReason(signal!));
    };
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchWithTimeout(
  fetcher: typeof fetch,
  input: string | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const parentSignal = init.signal;
  let timedOut = false;

  if (parentSignal?.aborted) {
    throw abortReason(parentSignal);
  }

  const onAbort = () => controller.abort(abortReason(parentSignal!));
  parentSignal?.addEventListener("abort", onAbort, { once: true });

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort(new TossTimeoutError(timeoutMs));
  }, timeoutMs);

  try {
    return await fetcher(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new TossTimeoutError(timeoutMs);
    }

    if (parentSignal?.aborted) {
      throw abortReason(parentSignal);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener("abort", onAbort);
  }
}
