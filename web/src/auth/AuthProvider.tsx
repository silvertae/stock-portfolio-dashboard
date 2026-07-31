import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

import { authGateway, type AuthGateway, type AuthUser } from "./gateway";

export type AuthStatus = "loading" | "signed-in" | "signed-out" | "unavailable";

type AuthContextValue = {
  error: string | null;
  getIdToken(): Promise<string | null>;
  isFirebaseAvailable: boolean;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  status: AuthStatus;
  user: AuthUser | null;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

type AuthProviderProps = PropsWithChildren<{
  gateway?: AuthGateway;
}>;

export function AuthProvider({
  children,
  gateway = authGateway,
}: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatus>(
    gateway.isAvailable ? "loading" : "unavailable",
  );

  useEffect(() => {
    if (!gateway.isAvailable) {
      return undefined;
    }

    return gateway.observe((nextUser) => {
      setUser(nextUser);
      setStatus(nextUser === null ? "signed-out" : "signed-in");
    });
  }, [gateway]);

  const signIn = useCallback(async () => {
    setError(null);

    try {
      await gateway.signIn();
    } catch {
      setError("Google 로그인에 실패했습니다. 다시 시도해 주세요.");
    }
  }, [gateway]);

  const signOut = useCallback(async () => {
    setError(null);

    try {
      await gateway.signOut();
    } catch {
      setError("로그아웃에 실패했습니다. 다시 시도해 주세요.");
    }
  }, [gateway]);

  const value = useMemo<AuthContextValue>(
    () => ({
      error,
      getIdToken: () => gateway.getIdToken(),
      isFirebaseAvailable: gateway.isAvailable,
      signIn,
      signOut,
      status,
      user,
    }),
    [error, gateway, signIn, signOut, status, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (value === undefined) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return value;
}
