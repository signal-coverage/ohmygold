import type { SelectOption } from "@/components/ui/Select";
import { accountOptions } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import { formSchema } from "@/lib/forms/checker";
import { CATEGORY_SUBTYPE, NO_PARENT, SUBTYPE_OPTIONS } from "./consts";
import type { AccountValues, CreatableKind, NewAccount } from "./types";

export function holdsMoney(kind: CreatableKind): boolean {
  return kind === "ASSET" || kind === "LIABILITY";
}

export function parentOptions(accounts: readonly Account[], kind: CreatableKind): SelectOption[] {
  return accountOptions(
    accounts.filter((a) => a.kind === kind && !a.isSystem && a.status === "OPEN"),
    accounts,
  );
}

const valuesOf = (options: readonly SelectOption[]) => options.map((option) => option.value);

export function accountSchema(accounts: readonly Account[], currencies: readonly SelectOption[]) {
  return formSchema<AccountValues, NewAccount>((values, check) => ({
    kind: values.kind,
    name: check.text("name", values.name, "Ingrese un nombre.", 120),
    subtype: holdsMoney(values.kind) ? check.choice("subtype", values.subtype, valuesOf(SUBTYPE_OPTIONS), "Elija un tipo.") : CATEGORY_SUBTYPE,
    ...(holdsMoney(values.kind) && { currency: check.choice("currency", values.currency, valuesOf(currencies), "Elija una moneda.") }),
    ...(values.parentId !== NO_PARENT.value && {
      parentId: check.choice("parentId", values.parentId, valuesOf(parentOptions(accounts, values.kind)), "Elija una cuenta de la lista."),
    }),
    openedAt: check.text("openedAt", values.openedAt, "Ingrese una fecha."),
  }));
}
