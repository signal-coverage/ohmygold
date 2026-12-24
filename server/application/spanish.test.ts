import { describe, expect, it } from "vitest";
import { toTrpcError } from "@/server/api/errors";
import { positiveDecimal } from "@/server/application/commands";
import { LedgerNotFoundError } from "@/server/application/errors";
import { SYSTEM_ACCOUNT_SPECS, fxClearingSpec } from "@/server/application/system-keys";

// The app is in Spanish and only in Spanish: what the server writes reaches the screen as it is.
describe("what the server writes for people", () => {
  it("names the accounts every new ledger is given", () => {
    expect([...SYSTEM_ACCOUNT_SPECS, fxClearingSpec("USD")].map((spec) => spec.name)).toEqual([
      "Saldos iniciales",
      "Ganancia por diferencia de cambio",
      "Pérdida por diferencia de cambio",
      "Redondeo",
      "Diferencia sin conciliar",
      "Comisiones",
      "Impuestos",
      "Intereses ganados",
      "Gastos",
      "Ingresos",
      "Cambio de moneda USD",
    ]);
  });

  it("says why something was refused, the messages of Zod included", () => {
    expect(new LedgerNotFoundError("x").message).toBe("el libro x no existe");
    expect(positiveDecimal.safeParse("0").error?.issues[0]?.message).toBe("debe ser mayor que cero");
    expect(positiveDecimal.safeParse(1).error?.issues[0]?.message).toContain("Entrada inválida");
    expect(toTrpcError(new Error("boom"), () => {}).message).toBe("Algo salió mal. Inténtelo de nuevo y avísenos si sigue pasando.");
  });
});
