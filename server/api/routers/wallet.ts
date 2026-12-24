import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { compact, ledgerId, ledgerInput } from "@/server/api/routers/shared";
import { createStarterWallet } from "@/server/application/use-cases/create-starter-wallet";
import { getWalletMovements } from "@/server/application/use-cases/get-wallet-movements";
import { getWalletOverview } from "@/server/application/use-cases/get-wallet-overview";

export const walletRouter = router({
  /** Gives someone without ledgers a ready one. Takes no input: the user id decides which. */
  createStarter: protectedProcedure.mutation(({ ctx }) => createStarterWallet(ctx.getDeps(), { actor: ctx.actor })),
  overview: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => getWalletOverview(ctx.getDeps(), { ...input, actor: ctx.actor })),
  movements: protectedProcedure
    .input(z.object({ ledgerId, limit: z.number().int().min(1).max(200).optional() }))
    .query(({ ctx, input }) => getWalletMovements(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
});
