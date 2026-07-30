export const APP_NAME = "Stock Portfolio";

export const HEALTH_RESPONSE = {
  service: "stock-portfolio-proxy",
  status: "ok",
} as const;

export type HealthResponse = typeof HEALTH_RESPONSE;
