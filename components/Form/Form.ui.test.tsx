import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Form } from "@/components/Form";
import { TextField } from "@/components/ui/TextField";

const field = <TextField label="Name" value="x" onChange={() => {}} />;

describe("Form", () => {
  it("submits with Enter and with its button", async () => {
    const onSubmit = vi.fn();
    render(
      <Form label="Thing" submitLabel="Save" onSubmit={onSubmit}>
        {field}
      </Form>,
    );
    expect(screen.getByRole("form", { name: "Thing" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Name"), "{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("cannot be submitted by any route when it is read-only", async () => {
    const onSubmit = vi.fn();
    render(
      <Form label="Thing" submitLabel="Save" onSubmit={onSubmit} readOnlyReason="You are a viewer">
        {field}
      </Form>,
    );
    await userEvent.type(screen.getByLabelText("Name"), "{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    screen.getByRole<HTMLFormElement>("form").requestSubmit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("announces its error and shows other actions", () => {
    render(
      <Form label="Thing" submitLabel="Save" onSubmit={() => {}} error="The period is locked" actions={<button type="button">Cancel</button>}>
        {field}
      </Form>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("The period is locked");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
