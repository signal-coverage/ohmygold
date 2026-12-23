import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Spinner } from "@/components/ui/Spinner";

describe("Spinner", () => {
  it("is a status named Loading unless told what is loading", () => {
    const { rerender } = render(<Spinner />);
    expect(screen.getByRole("status", { name: "Cargando" })).toBeInTheDocument();
    rerender(<Spinner label="Loading journal" />);
    expect(screen.getByRole("status", { name: "Loading journal" })).toBeInTheDocument();
  });
});
