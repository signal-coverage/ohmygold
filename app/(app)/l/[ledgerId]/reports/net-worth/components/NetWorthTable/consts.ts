import type { NetWorthTableProps } from "./types";

export const KIND_NAMES: Readonly<Record<NetWorthTableProps["lines"][number]["kind"], string>> = { ASSET: "Activo", LIABILITY: "Pasivo" };
