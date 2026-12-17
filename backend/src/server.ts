import { env, requireDatabaseUrl } from './config/env.js';
import { createQubroServer } from './app.js';
import { disconnectPrisma } from './database/prisma.js';

/**
 * Production entry point (Render Node service).
 * PORT comes from the environment (Render sets it); HOST defaults to
 * 0.0.0.0 so LAN devices can reach local development. Fails fast with a
 * clear message when DATABASE_URL is missing instead of starting broken.
 */
async function main(): Promise<void> {
  requireDatabaseUrl();
  const server = createQubroServer();
  await server.prisma.$connect();
  const stopSweeper = server.startBackground();

  server.httpServer.listen(env.port, env.host, () => {
    console.log(`[qubro] backend listening on ${env.host}:${env.port} (env=${env.nodeEnv})`);
    console.log(`[qubro] CORS origins: ${env.frontendUrls.join(', ')}${env.allowLanOrigins ? ' + private LAN (dev)' : ''}`);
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
