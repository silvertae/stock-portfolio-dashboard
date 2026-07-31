import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { App } from "./App";

vi.mock("./auth/gateway", () => ({
  authGateway: {
    async getIdToken() {
      return null;
    },
    isAvailable: false,
    observe(listener: (user: null) => void) {
      listener(null);
      return () => undefined;
    },
    async signIn() {},
    async signOut() {},
  },
}));

describe("App", () => {
  it("renders the local mock portfolio preview", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { name: "Portfolio Overview" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Local preview")).toBeInTheDocument();
    expect(screen.getAllByText("삼성전자")).not.toHaveLength(0);
    expect(
      screen.getByRole("table", { name: "목업 포트폴리오 목표 비중" }),
    ).toBeInTheDocument();
  });

  it("changes the selected chart period", () => {
    render(<App />);

    const monthButton = screen.getByRole("button", { name: "1M" });
    fireEvent.click(monthButton);

    expect(monthButton).toHaveAttribute("aria-pressed", "true");
  });
});
