import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

let client: PrismaClient | undefined;

/**
 * Prisma client singleton. Constructed lazily so importing this module never
 * crashes a process without DATABASE_URL (e.g. `npm run build`).
 * Callers that need the DB must set DATABASE_URL; otherwise this throws a
 * clear error.
 */
export function getPrisma(): PrismaClient {
  if (!client) {
    if (!env.databaseUrl) {
      throw new Error(
        'DATABASE_URL is not set. Copy backend/.env.example to backend/.env and set it ' +
          'to a PostgreSQL connection string. See backend/README.md.',
      );
    }
    client = new PrismaClient({
      log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return client;
}

export async function disconnectPrisma(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = undefined;
  }
}
