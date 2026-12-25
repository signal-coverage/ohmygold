import { accountRouter } from "@/server/api/routers/account";
import { auditRouter } from "@/server/api/routers/audit";
import { categoryRouter } from "@/server/api/routers/category";
import { ledgerRouter } from "@/server/api/routers/ledger";
import { operationRouter } from "@/server/api/routers/operation";
import { rateRouter } from "@/server/api/routers/rate";
import { reportRouter } from "@/server/api/routers/report";
import { settingsRouter } from "@/server/api/routers/settings";
import { walletRouter } from "@/server/api/routers/wallet";
import { workbookRouter } from "@/server/api/routers/workbook";
import { createCallerFactory, router } from "@/server/api/trpc";

export const appRouter = router({
  ledger: ledgerRouter,
  account: accountRouter,
  rate: rateRouter,
  operation: operationRouter,
  report: reportRouter,
  settings: settingsRouter,
  audit: auditRouter,
  workbook: workbookRouter,
  wallet: walletRouter,
  category: categoryRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
