import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Activity log: every session/node/task transition is recorded in the
 * activity_logs table AND written to the console (ARCH §3).
 * Logging failures never break the request that triggered them.
 */
export class ActivityService {
  constructor(private readonly prisma: PrismaClient) {}

  async log(
    sessionId: string | null,
    type: string,
    message: string,
    meta?: Record<string, unknown>,
  ): Promise<void> {
    console.log(`[qubro] ${type} session=${sessionId ?? '-'} ${message}`);
    try {
      await this.prisma.activityLog.create({
        data: {
          sessionId,
          type,
          message,
          meta: (meta ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
    } catch (err) {
      console.error('[qubro] activity log write failed', err);
    }
  }
}
