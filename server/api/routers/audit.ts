import { protectedProcedure, router } from "@/server/api/trpc";
import { ledgerInput } from "@/server/api/routers/shared";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";

export const auditRouter = router({
  integrityCheck: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => runIntegrityCheck(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
});
