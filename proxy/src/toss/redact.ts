const redacted = "[REDACTED]";
const sensitiveKeyPattern =
  /^(?:authorization|client[_-]?secret|access[_-]?token)$/i;

function redactString(value: string, secrets: readonly string[]): string {
  let result = value
    .replace(/Bearer\s+[^\s,"']+/gi, `Bearer ${redacted}`)
    .replace(/((?:client_secret|access_token)=)[^&\s]+/gi, `$1${redacted}`);

  for (const secret of secrets) {
    if (secret !== "") {
      result = result.replaceAll(secret, redacted);
    }
  }

  return result;
}

export function redactForLog(
  value: unknown,
  secrets: readonly string[] = [],
): unknown {
  if (typeof value === "string") {
    return redactString(value, secrets);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactForLog(item, secrets));
  }

  if (value instanceof Headers) {
    return redactForLog(Object.fromEntries(value.entries()), secrets);
  }

  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        sensitiveKeyPattern.test(key) ? redacted : redactForLog(item, secrets),
      ]),
    );
  }

  return value;
}
