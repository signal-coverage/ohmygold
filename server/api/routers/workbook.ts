import { protectedProcedure, router } from "@/server/api/trpc";
import { ledgerInput } from "@/server/api/routers/shared";
import { listImports } from "@/server/application/use-cases/list-imports";

/** Only what is data. The files themselves travel through `server/api/workbook-http.ts`. */
export const workbookRouter = router({
  imports: router({
    /** The workbook this ledger was imported from, if it was. */
    list: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => listImports(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  }),
});
