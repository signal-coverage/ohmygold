import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { currencyCode, ledgerId } from "@/server/api/routers/shared";
import { setDisplayCurrency } from "@/server/application/use-cases/set-display-currency";

export const settingsRouter = router({
  /** The caller's own reporting currency for this ledger; `null` clears it. Any member may set it. */
  setDisplayCurrency: protectedProcedure
    .input(z.object({ ledgerId, currency: currencyCode.nullable() }))
    .mutation(({ ctx, input }) => setDisplayCurrency(ctx.getDeps(), { ...input, actor: ctx.actor })),
});
