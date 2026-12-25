import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { useIdempotencyKey } from "@/lib/forms/idempotency";
import { useForm } from "@/lib/forms/useForm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const schema = z.object({ name: z.string().trim().min(1, "Enter a name"), currency: z.string().min(1, "Choose a currency") });
const VALID = { name: " Bank ", currency: "USD" };

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useIdempotencyKey", () => {
  it("is a uuid that survives renders and changes only on reset", () => {
    const { result, rerender } = renderHook(() => useIdempotencyKey());
    const first = result.current.key;
    expect(first).toMatch(UUID);
    rerender();
    expect(result.current.key).toBe(first);
    act(() => result.current.reset());
    expect(result.current.key).toMatch(UUID);
    expect(result.current.key).not.toBe(first);
  });

  it("works over http on a network address, where crypto.randomUUID does not exist", () => {
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    try {
      const { result } = renderHook(() => useIdempotencyKey());
      const first = result.current.key;
      act(() => result.current.reset());
      expect(result.current.key).toMatch(UUID);
      expect(result.current.key).not.toBe(first);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("useForm", () => {
  it("reports one error per field, does not submit, and clears a field's error when it changes", async () => {
    const onSubmit = vi.fn();
    const { result } = renderHook(() => useForm({ schema, initial: { name: " ", currency: "" }, onSubmit }));
    await act(() => result.current.submit());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ name: "Enter a name", currency: "Choose a currency" });
    act(() => result.current.setField("name", "Bank"));
    expect(result.current.values.name).toBe("Bank");
    expect(result.current.errors).toEqual({ currency: "Choose a currency" });
  });

  it("shows an error that belongs to no field as the form's", async () => {
    const pair = z.object({ from: z.string(), to: z.string() }).refine((v) => v.from !== v.to, "Choose two different accounts");
    const { result } = renderHook(() => useForm({ schema: pair, initial: { from: "a", to: "a" }, onSubmit: vi.fn() }));
    await act(() => result.current.submit());
    expect(result.current.formError).toBe("Choose two different accounts");
  });

  it("takes a whole new set of values at once, and forgets what was wrong with the old ones", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("No"));
    const { result } = renderHook(() => useForm({ schema, initial: VALID, onSubmit }));
    await act(() => result.current.submit());
    act(() => result.current.replaceValues({ name: "", currency: "ARS" }));
    expect(result.current.values).toEqual({ name: "", currency: "ARS" });
    expect(result.current.formError).toBeUndefined();
    await act(() => result.current.submit());
    expect(result.current.errors).toEqual({ name: "Enter a name" });
    act(() => result.current.replaceValues(VALID));
    expect(result.current.errors).toEqual({});
  });

  it("submits what the schema produced", async () => {
    const onSubmit = vi.fn();
    const { result } = renderHook(() => useForm({ schema, initial: VALID, onSubmit }));
    await act(() => result.current.submit());
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: "Bank", currency: "USD" }, { idempotencyKey: expect.stringMatching(UUID), confirmed: false });
  });

  it("does not submit again while submitting, not even within the same tick", async () => {
    const pending = deferred();
    const onSubmit = vi.fn(() => pending.promise);
    const { result } = renderHook(() => useForm({ schema, initial: VALID, onSubmit }));
    let first!: Promise<void>;
    act(() => {
      first = result.current.submit();
      void result.current.submit();
    });
    expect(result.current.isSubmitting).toBe(true);
    await act(() => result.current.submit());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve();
      await first;
    });
    expect(result.current.isSubmitting).toBe(false);
  });

  it("keeps the idempotency key when a submit fails, so the retry replays, and takes a new one after success", async () => {
    const keys: string[] = [];
    let fail = true;
    const onSubmit = vi.fn(async (_values: unknown, { idempotencyKey }: { idempotencyKey: string }) => {
      keys.push(idempotencyKey);
      if (fail) throw new Error("The period is locked through 2026-11-30.");
    });
    const { result } = renderHook(() => useForm({ schema, initial: VALID, onSubmit }));
    await act(() => result.current.submit());
    expect(result.current.formError).toBe("The period is locked through 2026-11-30.");
    expect(result.current.isSubmitting).toBe(false);
    fail = false;
    await act(() => result.current.submit());
    expect(result.current.formError).toBeUndefined();
    await act(() => result.current.submit());
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("never shows a machine-made message", async () => {
    const issues = JSON.stringify([{ code: "invalid_format", path: ["ledgerId"], message: "Invalid UUID" }], null, 2);
    const errors: unknown[] = [new Error(issues), new TypeError("Failed to fetch"), "boom"];
    const { result } = renderHook(() =>
      useForm({
        schema,
        initial: VALID,
        onSubmit: () => {
          throw errors.shift();
        },
      }),
    );
    await act(() => result.current.submit());
    expect(result.current.formError).toBe("Invalid UUID");
    await act(() => result.current.submit());
    expect(result.current.formError).toBe("No se pudo conectar con el servidor. Revise su conexión e inténtelo de nuevo.");
    await act(() => result.current.submit());
    expect(result.current.formError).toBe("Algo salió mal. Inténtelo de nuevo.");
  });
});
