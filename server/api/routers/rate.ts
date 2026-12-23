import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { compact, instant, ledgerId, ledgerInput } from "@/server/api/routers/shared";
import { addExchangeRate } from "@/server/application/use-cases/add-exchange-rate";
import { listRates } from "@/server/application/use-cases/list-rates";

export const rateRouter = router({
  list: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => listRates(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  add: protectedProcedure
    .input(
      z.object({
        ledgerId,
        /** R15: generate it on the client so a retry cannot add the rate twice. */
        rateId: z.uuid().optional(),
        base: z.string(),
        quote: z.string(),
        /** Plain decimal text: units of `quote` per unit of `base`. */
        rate: z.string(),
        effectiveAt: instant,
        source: z.string(),
        sourceType: z.enum(["MANUAL", "IMPORTED", "API"]),
        supersedesId: z.uuid().optional(),
      }),
    )
    .mutation(({ ctx, input }) => addExchangeRate(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
});
