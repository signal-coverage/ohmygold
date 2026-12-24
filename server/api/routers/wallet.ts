import { protectedProcedure, router } from "@/server/api/trpc";
import { createStarterWallet } from "@/server/application/use-cases/create-starter-wallet";

export const walletRouter = router({
  /** Gives someone without ledgers a ready one. Takes no input: the user id decides which. */
  createStarter: protectedProcedure.mutation(({ ctx }) => createStarterWallet(ctx.getDeps(), { actor: ctx.actor })),
});
