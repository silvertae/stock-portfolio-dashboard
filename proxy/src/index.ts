import { serve } from "@hono/node-server";

import { createApp } from "./app.js";
import { createFirebaseTokenVerifier } from "./auth/firebase.js";
import { readEnv } from "./env.js";
import { createTossClient } from "./toss/index.js";

const env = readEnv();
const app =
  env.api === undefined
    ? createApp()
    : createApp({
        allowedOrigins: env.api.allowedOrigins,
        ownerUid: env.api.ownerUid,
        tokenVerifier: createFirebaseTokenVerifier(env.api.firebaseProjectId),
        tossClient: createTossClient({
          baseUrl: env.api.tossBaseUrl,
          clientId: env.api.tossClientId,
          clientSecret: env.api.tossClientSecret,
        }),
      });

serve(
  {
    fetch: app.fetch,
    port: env.port,
  },
  (info) => {
    console.log(`Proxy listening on http://localhost:${info.port}`);
  },
);
