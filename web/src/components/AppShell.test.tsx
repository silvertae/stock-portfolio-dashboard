import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppShell } from "./AppShell";
import type { VerifiedSymbol } from "./SymbolSearch";

const verifiedSymbol = {} as VerifiedSymbol;

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({
    error: null,
    isFirebaseAvailable: false,
    signIn: vi.fn(),
    signOut: vi.fn(),
    status: "unavailable",
    user: null,
  }),
}));

vi.mock("./SymbolSearch", () => ({
  SymbolSearch: ({
    onVerifiedSymbol,
  }: {
    onVerifiedSymbol: (symbol: VerifiedSymbol) => void;
  }) => (
    <button onClick={() => onVerifiedSymbol(verifiedSymbol)} type="button">
      검증된 종목 선택
    </button>
  ),
}));

describe("AppShell", () => {
  it("closes the sidebar drawer after selecting a verified symbol", () => {
    const onVerifiedSymbol = vi.fn();

    render(
      <AppShell onVerifiedSymbol={onVerifiedSymbol}>
        <main>Dashboard</main>
      </AppShell>,
    );

    const menuButton = screen.getByRole("button", { name: "메뉴 열기" });
    fireEvent.click(menuButton);

    expect(menuButton).toHaveAttribute("aria-expanded", "true");

    const sidebar = document.getElementById("portfolio-navigation");
    expect(sidebar).not.toBeNull();
    fireEvent.click(
      within(sidebar as HTMLElement).getByRole("button", {
        name: "검증된 종목 선택",
      }),
    );

    expect(onVerifiedSymbol).toHaveBeenCalledWith(verifiedSymbol);
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", { name: "메뉴 닫기" }),
    ).not.toBeInTheDocument();
  });
});
