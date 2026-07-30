const DEFAULT_PORT = 8787;
const DEFAULT_TOSS_BASE_URL = "https://openapi.tossinvest.com";
const LOCAL_WEB_ORIGIN = "http://localhost:5173";

type EnvironmentSource = Record<string, string | undefined>;

export type ApiConfig = {
  allowedOrigins: string[];
  firebaseProjectId?: string;
  ownerUid: string;
  tossBaseUrl: string;
  tossClientId: string;
  tossClientSecret: string;
};

export type ProxyEnv = {
  api?: ApiConfig;
  port: number;
};

export function readPort(value = process.env.PORT): number {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_PORT;
  }

  const port = Number(value);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

function optionalValue(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized === "" ? undefined : normalized;
}

function readAllowedOrigins(
  value: string | undefined,
  isProduction: boolean,
): string[] {
  const configuredValue = optionalValue(value);

  if (configuredValue === undefined) {
    if (isProduction) {
      throw new Error("ALLOWED_ORIGINS is required in production.");
    }

    return [LOCAL_WEB_ORIGIN];
  }

  const origins = configuredValue.split(",").map((origin) => {
    const normalized = origin.trim();
    const url = new URL(normalized);

    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.origin !== normalized
    ) {
      throw new Error(
        "ALLOWED_ORIGINS must contain comma-separated exact HTTP origins.",
      );
    }

    return url.origin;
  });

  return [...new Set(origins)];
}

export function readEnv(source: EnvironmentSource = process.env): ProxyEnv {
  const isProduction = source.NODE_ENV === "production";
  const ownerUid = optionalValue(source.OWNER_UID);
  const tossClientId = optionalValue(source.TOSS_CLIENT_ID);
  const tossClientSecret = optionalValue(source.TOSS_CLIENT_SECRET);
  const configuredApiValues = [ownerUid, tossClientId, tossClientSecret];

  if (configuredApiValues.every((value) => value === undefined)) {
    if (isProduction) {
      throw new Error(
        "OWNER_UID, TOSS_CLIENT_ID, and TOSS_CLIENT_SECRET are required in production.",
      );
    }

    return {
      port: readPort(source.PORT),
    };
  }

  if (configuredApiValues.some((value) => value === undefined)) {
    throw new Error(
      "OWNER_UID, TOSS_CLIENT_ID, and TOSS_CLIENT_SECRET must be configured together.",
    );
  }

  return {
    api: {
      allowedOrigins: readAllowedOrigins(source.ALLOWED_ORIGINS, isProduction),
      firebaseProjectId: optionalValue(source.FIREBASE_PROJECT_ID),
      ownerUid: ownerUid as string,
      tossBaseUrl: optionalValue(source.TOSS_BASE_URL) ?? DEFAULT_TOSS_BASE_URL,
      tossClientId: tossClientId as string,
      tossClientSecret: tossClientSecret as string,
    },
    port: readPort(source.PORT),
  };
}
