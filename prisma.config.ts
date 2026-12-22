import "dotenv/config";
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

export default definePrismaConfig({
  skills: {
    agents: ["claude", "cursor", "agents", "devin"],
  },
  orm: ormConfig({
    contract: "./server/db/contract.prisma",
    db: {
      connection: process.env["DATABASE_URL"]!,
    },
    migrations: { dir: "./server/db/migrations" },
  }),
});
