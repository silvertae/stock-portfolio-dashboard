import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./App";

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
