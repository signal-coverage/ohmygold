import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { accountId, compact, ledgerId, ledgerInput, localDate } from "@/server/api/routers/shared";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { createAccount } from "@/server/application/use-cases/create-account";
import { listAccounts } from "@/server/application/use-cases/list-accounts";
import { reopenAccount } from "@/server/application/use-cases/reopen-account";

const target = z.object({ ledgerId, accountId });

export const accountRouter = router({
  list: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => listAccounts(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  create: protectedProcedure
    .input(
      z.object({
        ledgerId,
        /** R15: generate it on the client so a retry cannot create a second account. */
        accountId: accountId.optional(),
        kind: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
        name: z.string(),
        subtype: z.string(),
        currency: z.string().optional(),
        parentId: accountId.optional(),
        openedAt: localDate,
      }),
    )
    .mutation(({ ctx, input }) => createAccount(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  close: protectedProcedure.input(target).mutation(({ ctx, input }) => closeAccount(ctx.getDeps(), { ...input, actor: ctx.actor })),
  reopen: protectedProcedure.input(target).mutation(({ ctx, input }) => reopenAccount(ctx.getDeps(), { ...input, actor: ctx.actor })),
});
