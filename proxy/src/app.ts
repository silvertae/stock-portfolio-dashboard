import { HEALTH_RESPONSE } from "@stock-portfolio/shared";
import { Hono } from "hono";

export const app = new Hono();

app.get("/healthz", (context) => context.json(HEALTH_RESPONSE));
