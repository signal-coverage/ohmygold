import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "./contract.d.ts";
import contractJson from "./contract.json" with { type: "json" };
import { withExplicitSslMode } from "./ssl-mode";

export const contract = contractFromJson<Contract>(contractJson);

/** The Prisma 8 client for one Postgres database. Callers own it and must `await db.close()`. */
export function createDb(url: string) {
  return postgres({ contract, url: withExplicitSslMode(url) });
}

export type Db = ReturnType<typeof createDb>;
