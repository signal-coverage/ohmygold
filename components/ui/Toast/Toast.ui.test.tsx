import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/Button";
import { ToastProvider, useToast } from "@/components/ui/Toast";

function Trigger() {
  const toast = useToast();
  return (
    <>
      <Button onPress={() => toast.success("Account created")}>Succeed</Button>
      <Button onPress={() => toast.error("The period is locked")}>Fail</Button>
    </>
  );
}

describe("Toast", () => {
  it("announces success and error messages, and each can be dismissed", async () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Succeed" }));
    expect(await screen.findByText("Account created")).toBeInTheDocument();
    const dialog = screen.getByText("Account created").closest('[role="alertdialog"]') as HTMLElement;
    expect(dialog).toHaveAccessibleName("Account created");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByText("Account created")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Fail" }));
    expect(await screen.findByText("The period is locked")).toBeInTheDocument();
  });

  it("refuses to be used without its provider, so a message is never lost silently", () => {
    expect(() => render(<Trigger />)).toThrow("useToast needs a ToastProvider");
  });
});
