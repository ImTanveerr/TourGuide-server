import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { fromCents } from "../utils/money";
import { config } from "./env";

const createPrismaClient = () => {
  const pool = new Pool({ connectionString: config.databaseUrl });

  const client = new PrismaClient({
    adapter: new PrismaPg(pool),
    // Never load password hashes unless a query explicitly asks for them
    // (login and change-password use `omit: { password: false }`).
    // Returning a user object can therefore never leak a hash.
    omit: { user: { password: true } },
    // Set PRISMA_LOG_QUERIES=true to print every SQL query while debugging.
    log:
      process.env.PRISMA_LOG_QUERIES === "true"
        ? ["query", "error", "warn"]
        : ["error", "warn"],
  });

  // Money columns hold integer cents. Every read also gets the matching dollar
  // field (tourFee, totalPrice, ...), including on included relations, so API
  // responses keep using dollars while all arithmetic stays in exact cents.
  return client.$extends({
    result: {
      listing: {
        tourFee: { needs: { tourFeeCents: true }, compute: (l) => fromCents(l.tourFeeCents) },
      },
      booking: {
        totalPrice: { needs: { totalPriceCents: true }, compute: (b) => fromCents(b.totalPriceCents) },
        platformFee: { needs: { platformFeeCents: true }, compute: (b) => fromCents(b.platformFeeCents) },
      },
      payment: {
        amount: { needs: { amountCents: true }, compute: (p) => fromCents(p.amountCents) },
      },
      guideProfile: {
        dailyRate: {
          needs: { dailyRateCents: true },
          compute: (g) => (g.dailyRateCents === null ? null : fromCents(g.dailyRateCents)),
        },
      },
    },
  });
};

export type DbClient = ReturnType<typeof createPrismaClient>;

/** The client available inside prisma.$transaction(async (tx) => ...). */
export type TxClient = Omit<
  DbClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;

// Reuse one client across hot reloads in development.
const globalForPrisma = global as unknown as { prisma?: DbClient };

export const prisma: DbClient = globalForPrisma.prisma ?? createPrismaClient();

if (!config.isProduction) {
  globalForPrisma.prisma = prisma;
}
