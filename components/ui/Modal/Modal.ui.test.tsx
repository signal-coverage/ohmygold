import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/TextField";

function Harness({ onClose }: { onClose?: () => void }) {
  const [isOpen, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button onPress={() => setOpen(true)}>Open</Button>
      <Modal
        title="Reverse operation"
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
          onClose?.();
        }}
        footer={<Button variant="danger">Reverse</Button>}
      >
        <TextField label="Reason" value={reason} onChange={setReason} />
      </Modal>
    </>
  );
}

describe("Modal", () => {
  it("is a dialog named by its title and focuses its first control", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("dialog", { name: "Reverse operation" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Reason")).toHaveFocus());
  });

  it("focuses the first footer action when the body has no control", async () => {
    render(
      <Modal title="Archive" isOpen onClose={() => {}} footer={<Button>Cancel</Button>}>
        This cannot be undone.
      </Modal>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
  });

  it("closes on Escape and gives focus back to the control that opened it", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Open" })).toHaveFocus());
  });

  it("keeps Tab inside the dialog", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(screen.getByLabelText("Reason")).toHaveFocus());
    for (let i = 0; i < 5; i++) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("offers a labelled close button", async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Archive" isOpen onClose={onClose}>
        Body
      </Modal>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
