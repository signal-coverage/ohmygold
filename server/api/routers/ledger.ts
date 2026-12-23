import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { ledgerId, ledgerInput, localDate } from "@/server/api/routers/shared";
import { SYSTEM_CURRENCIES } from "@/server/application/system-currencies";
import { advanceLockedThrough } from "@/server/application/use-cases/advance-locked-through";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { createLedger } from "@/server/application/use-cases/create-ledger";
import { getLedgerOverview } from "@/server/application/use-cases/get-ledger-overview";
import { listLedgers } from "@/server/application/use-cases/list-ledgers";
import { reopenPeriod } from "@/server/application/use-cases/reopen-period";

export const ledgerRouter = router({
  list: protectedProcedure.query(({ ctx }) => listLedgers(ctx.getDeps(), { actor: ctx.actor })),
  overview: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => getLedgerOverview(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  /** The currencies a new ledger can be kept in. Needs no ledger. */
  systemCurrencies: protectedProcedure.query(() => SYSTEM_CURRENCIES.map((c) => ({ code: c.code, name: c.name, kind: c.kind, scale: c.scale }))),
  create: protectedProcedure
    .input(z.object({ ledgerId, name: z.string(), functionalCurrency: z.string(), timezone: z.string() }))
    .mutation(({ ctx, input }) => createLedger(ctx.getDeps(), { ...input, actor: ctx.actor })),
  archive: protectedProcedure.input(ledgerInput).mutation(({ ctx, input }) => archiveLedger(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  lockPeriod: protectedProcedure
    .input(z.object({ ledgerId, date: localDate }))
    .mutation(({ ctx, input }) => advanceLockedThrough(ctx.getDeps(), { ...input, actor: ctx.actor })),
  reopenPeriod: protectedProcedure
    .input(z.object({ ledgerId, date: localDate, reason: z.string() }))
    .mutation(({ ctx, input }) => reopenPeriod(ctx.getDeps(), { ...input, actor: ctx.actor })),
});
