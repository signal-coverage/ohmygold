import { useLocale } from "@heroui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/ui/LocaleProvider";

function Probe() {
  return <p>{useLocale().locale}</p>;
}

describe("LocaleProvider", () => {
  it("gives the built-in labels and dates of the components Spanish, whatever the browser asks for", () => {
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>,
    );
    expect(screen.getByText("es-AR")).toBeInTheDocument();
  });
});
