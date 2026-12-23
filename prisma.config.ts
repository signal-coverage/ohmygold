import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";
import { loadEnvFiles, migrationUrl } from "./server/db/connection";
import { withExplicitSslMode } from "./server/db/ssl-mode";

loadEnvFiles(process.env);
// Undefined where no database is configured: `prisma contract emit` needs none.
const url = migrationUrl(process.env) as string | undefined;

export default definePrismaConfig({
  skills: {
    agents: ["claude"],
  },
  orm: ormConfig({
    contract: "./server/db/contract.prisma",
    db: {
      connection: url && withExplicitSslMode(url),
    },
    migrations: { dir: "./server/db/migrations" },
  }),
});
