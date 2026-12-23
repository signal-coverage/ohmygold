import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";

describe("Tooltip", () => {
  it("appears on keyboard focus and describes its trigger", async () => {
    render(
      <Tooltip content="Closing rate of the day">
        <Button>Rate</Button>
      </Tooltip>,
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await userEvent.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Closing rate of the day");
    expect(screen.getByRole("button", { name: "Rate" })).toHaveAccessibleDescription("Closing rate of the day");
  });
});
