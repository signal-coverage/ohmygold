import { auth } from "@clerk/nextjs/server";
import { connection } from "next/server";
import { createWorkbookHandlers } from "@/server/api/workbook-http";

const { template, exportLedger, preview, importWorkbook } = createWorkbookHandlers({
  resolveUserId: async () => {
    const { userId } = await auth();
    return userId;
  },
});

/** The build tries to prerender every GET. This stops it here, before the handler takes "no request" for a failure and logs it. */
const atRequestTime = (handler: typeof template) => async (req: Request) => {
  await connection();
  return handler(req);
};

export const workbookHandlers = { template: atRequestTime(template), exportLedger: atRequestTime(exportLedger), preview, importWorkbook };
