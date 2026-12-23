import { describe, expect, it } from "vitest";
import { DEFAULT_DECIMAL_SEPARATOR, figureText } from "@/server/domain/money/number-format";
import { CurrencyNettingError, UnbalancedEntryError } from "@/server/domain/ledger/balance-entry";
import { AmountPrecisionError } from "@/server/domain/money/money";
import { InsufficientLotsError, InvalidQuantityError } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";

const ARS = { code: "ARS", kind: "FIAT" as const, scale: 2 };

describe("figures in server messages", () => {
  it("are written for people, with a decimal comma by default", () => {
    expect(DEFAULT_DECIMAL_SEPARATOR).toBe(",");
    expect(figureText("-1234567.5")).toBe("-1.234.567,5");
    expect(figureText("1000")).toBe("1.000");
    expect(figureText("1234.5", ".")).toBe("1,234.5");
  });

  it("leave what is not a number as it is, rather than fail while an error is being written", () => {
    expect(figureText("NaN")).toBe("NaN");
    expect(figureText("Infinity")).toBe("Infinity");
  });

  it("are written that way by the domain errors that quote them", () => {
    expect(new UnbalancedEntryError(d("1000.5"), d("0.01")).message).toBe("El asiento difiere en 1.000,5 en moneda funcional (redondeo permitido: 0,01)");
    expect(new CurrencyNettingError("USD", d("-1000.5")).message).toBe("Los importes en USD suman -1.000,5 y deberían sumar 0");
    expect(new AmountPrecisionError(d("1500.125"), ARS).message).toBe("1.500,125 tiene más de 2 decimales para ARS");
    expect(new InvalidQuantityError(d("-1.5")).message).toBe("La cantidad debe ser mayor que cero y se recibió -1,5");
    expect(new InsufficientLotsError("bank", "USDC", d("1500.5"), d("0.000000000000000001")).message).toBe(
      "No se pueden retirar 1.500,5 USDC de la cuenta bank: sus lotes solo tienen 0,000000000000000001",
    );
  });
});
