import { env, requireDatabaseUrl } from './config/env.js';
import { createQubroServer } from './app.js';
import { disconnectPrisma } from './database/prisma.js';

/**
 * Production entry point (Render Node service).
 * PORT comes from the environment (Render sets it); CORS is restricted
 * to FRONTEND_URL. Fails fast with a clear message when DATABASE_URL
 * is missing instead of starting a broken server.
 */
async function main(): Promise<void> {
  requireDatabaseUrl();
  const server = createQubroServer();
  await server.prisma.$connect();
  const stopSweeper = server.startBackground();

  server.httpServer.listen(env.port, () => {
    console.log(`[qubro] backend listening on :${env.port} (env=${env.nodeEnv})`);
    console.log(`[qubro] CORS origin: ${env.frontendUrl}`);
    console.log(`[qubro] session TTL: ${env.sessionTtlMinutes} min`);
  });

  const shutdown = (signal: string): void => {
    console.log(`[qubro] ${signal} received, shutting down`);
    stopSweeper();
    void server
      .close()
      .then(() => disconnectPrisma())
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[qubro] failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
