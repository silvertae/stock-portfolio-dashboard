import { useMemo } from "react";

import { useAuth } from "../auth/AuthProvider";
import { createPortfolioApiClient } from "./client";

const proxyBaseUrl =
  import.meta.env.VITE_PROXY_BASE_URL ?? "http://localhost:8787";

export function usePortfolioApi() {
  const { getIdToken, signOut } = useAuth();

  return useMemo(
    () =>
      createPortfolioApiClient({
        baseUrl: proxyBaseUrl,
        getIdToken,
        onAuthenticationExpired: () => {
          void signOut();
        },
      }),
    [getIdToken, signOut],
  );
}
