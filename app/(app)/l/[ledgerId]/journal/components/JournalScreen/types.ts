import type { RouterInputs, RouterOutputs } from "@/lib/trpc/client";

export type JournalItem = RouterOutputs["operation"]["journal"]["items"][number];
export type JournalFilters = Pick<RouterInputs["operation"]["journal"], "from" | "to" | "accountId">;
