import type { RouterOutputs } from "@/lib/trpc/client";

export type Account = RouterOutputs["account"]["list"][number];
export type AccountKind = Account["kind"];
