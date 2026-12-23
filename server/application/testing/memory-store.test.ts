import { createMemoryStore } from "@/server/application/testing/memory-store";
import { seedLedgerVia } from "@/server/application/testing/fixtures";
import { runStoreContract } from "@/server/application/testing/store-contract";

runStoreContract("in-memory", async () => {
  const { unitOfWork } = createMemoryStore();
  return { unitOfWork, seedLedger: () => seedLedgerVia(unitOfWork), close: async () => {} };
});
