import { errorResponseSchema } from "@stock-portfolio/shared/contracts";

export class TossUpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
    readonly requestId: string | undefined,
    readonly headerRequestId: string | undefined,
    readonly data: Record<string, unknown> | null | undefined,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "TossUpstreamError";
  }
}

async function readBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type");

  try {
    if (contentType?.includes("json")) {
      return await response.json();
    }

    const text = await response.text();
    return text === "" ? undefined : text;
  } catch {
    return undefined;
  }
}

export async function toTossUpstreamError(
  response: Response,
): Promise<TossUpstreamError> {
  const body = await readBody(response);
  const envelope = errorResponseSchema.safeParse(body);
  const oauthBody =
    typeof body === "object" && body !== null && "error" in body
      ? (body as { error?: unknown; error_description?: unknown })
      : undefined;
  const oauthCode =
    typeof oauthBody?.error === "string" ? oauthBody.error : undefined;
  const oauthMessage =
    typeof oauthBody?.error_description === "string"
      ? oauthBody.error_description
      : undefined;
  const headerRequestId = response.headers.get("X-Request-Id") ?? undefined;
  const apiError = envelope.success ? envelope.data.error : undefined;

  return new TossUpstreamError(
    apiError?.message ||
      oauthMessage ||
      `Toss upstream responded with ${response.status}.`,
    response.status,
    apiError?.code ?? oauthCode,
    apiError?.requestId ?? headerRequestId,
    headerRequestId,
    apiError?.data,
    body,
  );
}
