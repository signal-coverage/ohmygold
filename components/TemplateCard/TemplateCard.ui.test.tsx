import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TemplateCard } from "@/components/TemplateCard";
import { sheetLabel } from "@/server/application/workbook/schema";

describe("TemplateCard", () => {
  it("names the instructions sheet as the file does", () => {
    render(<TemplateCard />);
    expect(screen.getByText(new RegExp(`una hoja ${sheetLabel("Instructions")}\\.`))).toBeDefined();
  });
});
