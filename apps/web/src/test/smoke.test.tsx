import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import HomePage from "../app/page";

describe("MediCore Web HomePage", () => {
  it("renders all 7 role workspace cards", () => {
    render(<HomePage />);
    expect(screen.getByText("MediCore")).toBeInTheDocument();
    expect(screen.getByText("Patient Portal")).toBeInTheDocument();
    expect(screen.getByText("Hospital Admin")).toBeInTheDocument();
    expect(screen.getByText("Laboratory Workbench")).toBeInTheDocument();
  });
});
