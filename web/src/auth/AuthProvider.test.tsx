import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AuthProvider, useAuth } from "./AuthProvider";
import type { AuthGateway, AuthUser } from "./gateway";

function AuthState() {
  const { signIn, signOut, status, user } = useAuth();

  return (
    <>
      <span>{status}</span>
      <span>{user?.uid ?? "anonymous"}</span>
      <button onClick={signIn} type="button">
        로그인
      </button>
      <button onClick={signOut} type="button">
        로그아웃
      </button>
    </>
  );
}

function createFakeGateway(): AuthGateway {
  let currentUser: AuthUser | null = null;
  let listener: ((user: AuthUser | null) => void) | undefined;

  return {
    async getIdToken() {
      return currentUser === null ? null : "fresh-id-token";
    },
    isAvailable: true,
    observe(nextListener) {
      listener = nextListener;
      listener(currentUser);
      return () => {
        listener = undefined;
      };
    },
    async signIn() {
      currentUser = {
        displayName: "Owner",
        email: "owner@example.com",
        emailVerified: true,
        photoUrl: null,
        uid: "owner-uid",
      };
      listener?.(currentUser);
    },
    async signOut() {
      currentUser = null;
      listener?.(null);
    },
  };
}

describe("AuthProvider", () => {
  it("updates its rendered state for login and logout", async () => {
    render(
      <AuthProvider gateway={createFakeGateway()}>
        <AuthState />
      </AuthProvider>,
    );

    expect(screen.getByText("signed-out")).toBeInTheDocument();
    expect(screen.getByText("anonymous")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByText("owner-uid")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(await screen.findByText("signed-out")).toBeInTheDocument();
  });
});
