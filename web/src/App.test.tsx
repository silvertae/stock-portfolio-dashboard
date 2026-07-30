import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./App";

describe("App", () => {
  it("renders the shared application name", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { name: "Stock Portfolio" }),
    ).toBeInTheDocument();
  });
});
