import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { accountId, compact, confirmed, instant, ledgerId, localDate } from "@/server/api/routers/shared";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { declareBalanceAssertion } from "@/server/application/use-cases/declare-balance-assertion";
import { getJournal } from "@/server/application/use-cases/get-journal";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";

/** A posting command. Its shape is checked by the use case (one schema per operation type), so this only insists on an object. */
const command = z.record(z.string(), z.unknown());

export const operationRouter = router({
  post: protectedProcedure
    .input(z.object({ ledgerId, command, categoryId: z.uuid().optional(), confirmed }))
    .mutation(({ ctx, input }) => postOperation(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  reverse: protectedProcedure
    .input(z.object({ ledgerId, operationId: z.uuid(), idempotencyKey: z.string(), reason: z.string(), effectiveAt: instant.optional(), confirmed }))
    .mutation(({ ctx, input }) => reverseOperation(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  correct: protectedProcedure
    .input(
      z.object({
        ledgerId,
        operationId: z.uuid(),
        reason: z.string(),
        replacement: command,
        categoryId: z.uuid().optional(),
        reverseAt: instant.optional(),
        redateIfLocked: z.boolean().optional(),
        confirmed,
      }),
    )
    .mutation(({ ctx, input }) => correctOperation(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  journal: protectedProcedure
    .input(
      z.object({
        ledgerId,
        from: localDate.optional(),
        to: localDate.optional(),
        accountId: accountId.optional(),
        categoryId: z.uuid().optional(),
        cursor: z.string().optional(),
        limit: z.number().int().optional(),
        recordedUpTo: instant.optional(),
      }),
    )
    .query(({ ctx, input }) => getJournal(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  assert: protectedProcedure
    .input(z.object({ ledgerId, accountId, asOf: instant, nativeAmount: z.string(), evidenceRef: z.string().optional() }))
    .mutation(({ ctx, input }) => declareBalanceAssertion(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
});
