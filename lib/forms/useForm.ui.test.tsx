import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Form } from "@/components/Form";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/TextField";
import { useForm, type UseFormOptions } from "@/lib/forms/useForm";
import { apiError } from "@/lib/testing/apiError";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { quickUser } from "@/lib/testing/user";

const TITLE = "El saldo quedaría en negativo";
const ACCOUNTS = [
  { accountId: "a", name: "Banco", currency: "ARS", current: "1000", resulting: "-500" },
  { accountId: "b", name: "Efectivo", currency: "ARS", current: "200", resulting: "-800" },
];

const schema = z.object({ amount: z.string().trim() });
type Values = z.input<typeof schema>;
type OnSubmit = UseFormOptions<Values, Values>["onSubmit"];

const belowZero = () => apiError("Esta operación deja en negativo: Banco, Efectivo.", { code: "UNPROCESSABLE_CONTENT", appCode: "BALANCE_BELOW_ZERO", belowZero: ACCOUNTS });

/** As the server does: refuses until the request says it was accepted. */
const refusingUnlessConfirmed = () =>
  vi.fn<OnSubmit>(async (_output, { confirmed }) => {
    if (!confirmed) throw belowZero();
  });

function Movement(options: { onSubmit: OnSubmit; canConfirmBelowZero?: boolean }) {
  const form = useForm({ schema, initial: { amount: "" }, ...options });
  return (
    <Form label="Movimiento" submitLabel="Guardar" onSubmit={() => void form.submit()} isSubmitting={form.isSubmitting} error={form.formError} belowZero={form.belowZero}>
      <TextField label="Importe" value={form.values.amount} onChange={(amount) => form.setField("amount", amount)} />
    </Form>
  );
}

const contextOf = (onSubmit: ReturnType<typeof refusingUnlessConfirmed>, call: number) => onSubmit.mock.calls[call]![1];
const dialog = () => screen.findByRole("dialog", { name: TITLE });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: TITLE })).not.toBeInTheDocument());
const press = async (name: string) => quickUser().click(await screen.findByRole("button", { name }));

async function typeAndSave() {
  await quickUser().type(screen.getByLabelText("Importe"), "1500");
  await press("Guardar");
}

describe("a submit that would leave money below zero", () => {
  it("shows every account with its figures instead of an error", async () => {
    await renderInLedger(<Movement canConfirmBelowZero onSubmit={refusingUnlessConfirmed()} />);
    await typeAndSave();
    const [bank, cash] = within(await dialog()).getAllByRole("listitem");
    expect(bank).toHaveTextContent(/^BancoSaldo actual1\.000,00 ARSSaldo resultante-500,00 ARS$/);
    expect(cash).toHaveTextContent(/^EfectivoSaldo actual200,00 ARSSaldo resultante-800,00 ARS$/);
    expect(screen.queryByText(/deja en negativo/)).not.toBeInTheDocument();
  });

  it("sends the same request again, marked as confirmed and with the same key, on Registrar igual", async () => {
    const onSubmit = refusingUnlessConfirmed();
    await renderInLedger(<Movement canConfirmBelowZero onSubmit={onSubmit} />);
    await typeAndSave();
    expect(contextOf(onSubmit, 0).confirmed).toBe(false);
    await press("Registrar igual");
    await closed();
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmit.mock.calls[1]).toEqual([{ amount: "1500" }, { idempotencyKey: contextOf(onSubmit, 0).idempotencyKey, confirmed: true }]);
  });

  it("asks again for the next write, which has its own key", async () => {
    const onSubmit = refusingUnlessConfirmed();
    await renderInLedger(<Movement canConfirmBelowZero onSubmit={onSubmit} />);
    await typeAndSave();
    await press("Registrar igual");
    await closed();
    await press("Guardar");
    expect(await dialog()).toBeInTheDocument();
    expect(contextOf(onSubmit, 2).confirmed).toBe(false);
    expect(contextOf(onSubmit, 2).idempotencyKey).not.toBe(contextOf(onSubmit, 0).idempotencyKey);
  });

  it.each(["Cancelar", "Escape"])("closes on %s, keeps what was typed and sends nothing", async (way) => {
    const onSubmit = refusingUnlessConfirmed();
    await renderInLedger(<Movement canConfirmBelowZero onSubmit={onSubmit} />);
    await typeAndSave();
    await dialog();
    if (way === "Escape") await quickUser().keyboard("{Escape}");
    else await press(way);
    await closed();
    expect(screen.getByLabelText("Importe")).toHaveValue("1500");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows what else was wrong with the confirmed request", async () => {
    const onSubmit = vi.fn<OnSubmit>(async (_output, { confirmed }) => {
      throw confirmed ? new Error("La cuenta está cerrada.") : belowZero();
    });
    await renderInLedger(<Movement canConfirmBelowZero onSubmit={onSubmit} />);
    await typeAndSave();
    await press("Registrar igual");
    await closed();
    expect(await screen.findByRole("alert")).toHaveTextContent("La cuenta está cerrada.");
  });

  it("asks inside a form that is already in a dialog, and leaves that one open", async () => {
    const onSubmit = refusingUnlessConfirmed();
    const onClose = vi.fn();
    await renderInLedger(
      <Modal title="Anular" isOpen onClose={onClose}>
        <Movement canConfirmBelowZero onSubmit={onSubmit} />
      </Modal>,
    );
    await typeAndSave();
    await dialog();
    await quickUser().keyboard("{Escape}");
    await closed();
    expect(screen.getByRole("dialog", { name: "Anular" })).toBeInTheDocument();
    expect(screen.getByLabelText("Importe")).toHaveValue("1500");
    await press("Guardar");
    await press("Registrar igual");
    await closed();
    expect(screen.getByRole("dialog", { name: "Anular" })).toBeInTheDocument();
    expect(contextOf(onSubmit, 2).confirmed).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("a form that cannot confirm yet", () => {
  it("shows the server's sentence when refused below zero, and keeps what was typed", async () => {
    const onSubmit = refusingUnlessConfirmed();
    await renderInLedger(<Movement onSubmit={onSubmit} />);
    await typeAndSave();
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta operación deja en negativo: Banco, Efectivo.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Importe")).toHaveValue("1500");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(contextOf(onSubmit, 0).confirmed).toBe(false);
  });
});

describe("useForm's refusal below zero", () => {
  async function refused() {
    const onSubmit = refusingUnlessConfirmed();
    const view = renderHook(() => useForm({ schema, initial: { amount: "1500" }, onSubmit, canConfirmBelowZero: true }));
    await act(() => view.result.current.submit());
    return { ...view, onSubmit };
  }

  it("is not a form error, though its code can be read", async () => {
    const { result } = await refused();
    expect(result.current.belowZero?.accounts).toEqual(ACCOUNTS);
    expect(result.current.formError).toBeUndefined();
    expect(result.current.errorCode).toBe("BALANCE_BELOW_ZERO");
    expect(result.current.isSubmitting).toBe(false);
  });

  it.each(["clearError", "replaceValues", "cancel"] as const)("is forgotten by %s", async (way) => {
    const { result } = await refused();
    expect(result.current.belowZero).toBeDefined();
    act(() => {
      if (way === "clearError") result.current.clearError();
      else if (way === "replaceValues") result.current.replaceValues({ amount: "" });
      else result.current.belowZero!.cancel();
    });
    expect(result.current.belowZero).toBeUndefined();
    expect(result.current.errorCode).toBeUndefined();
  });

  it("confirms once, however many times it is pressed", async () => {
    const { result, onSubmit } = await refused();
    const { confirm } = result.current.belowZero!;
    await act(async () => {
      await Promise.all([confirm(), confirm()]);
    });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
