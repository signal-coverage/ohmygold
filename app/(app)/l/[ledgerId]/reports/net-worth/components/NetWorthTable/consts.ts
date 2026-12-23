import type { AccountKind } from "@/lib/accounts/types";

export const KIND_NAMES: Readonly<Partial<Record<AccountKind, string>>> = { ASSET: "Asset", LIABILITY: "Liability" };
