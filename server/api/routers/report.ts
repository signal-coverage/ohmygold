import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { accountId, compact, currencyCode, instant, ledgerId, localDate } from "@/server/api/routers/shared";
import { getAccountStatement } from "@/server/application/use-cases/get-account-statement";
import { getBalances } from "@/server/application/use-cases/get-balances";
import { getCashFlow } from "@/server/application/use-cases/get-cash-flow";
import { getIncomeExpense } from "@/server/application/use-cases/get-income-expense";
import { getNetWorth } from "@/server/application/use-cases/get-net-worth";
import { getNetWorthBridge } from "@/server/application/use-cases/get-net-worth-bridge";

const asOf = { asOf: instant.optional(), recordedUpTo: instant.optional() };
const period = { ledgerId, from: localDate, to: localDate, recordedUpTo: instant.optional() };

export const reportRouter = router({
  balances: protectedProcedure.input(z.object({ ledgerId, ...asOf })).query(({ ctx, input }) => getBalances(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  netWorth: protectedProcedure
    .input(z.object({ ledgerId, ...asOf, displayCurrency: currencyCode.optional() }))
    .query(({ ctx, input }) => getNetWorth(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  incomeExpense: protectedProcedure
    .input(z.object({ ...period, displayCurrency: currencyCode.optional() }))
    .query(({ ctx, input }) => getIncomeExpense(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  cashFlow: protectedProcedure.input(z.object(period)).query(({ ctx, input }) => getCashFlow(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  statement: protectedProcedure
    .input(z.object({ ledgerId, accountId, from: localDate.optional(), to: localDate.optional(), recordedUpTo: instant.optional() }))
    .query(({ ctx, input }) => getAccountStatement(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
  bridge: protectedProcedure
    .input(z.object({ ...period, displayCurrency: currencyCode.optional() }))
    .query(({ ctx, input }) => getNetWorthBridge(ctx.getDeps(), { ...compact(input), actor: ctx.actor })),
});
