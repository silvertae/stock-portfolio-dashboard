import { serve } from "@hono/node-server";

import { app } from "./app.js";
import { readEnv } from "./env.js";

const env = readEnv();

serve(
  {
    fetch: app.fetch,
    port: env.port,
  },
  (info) => {
    console.log(`Proxy listening on http://localhost:${info.port}`);
  },
);
