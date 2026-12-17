import {
  validateTaskResult as sharedValidate,
  type TaskPayload,
  type TaskResult,
} from '@qubro/shared';

/**
 * Result validation (ARCH §3): never trust a node's result blindly.
 * Ownership / session-membership / duplicate checks live in TaskService
 * (they need the DB); the cryptographic + numerical checks delegate to the
 * shared `validateTaskResult`: vertex count, SHA-256 checksum, and a local
 * spot-check of sampled vertices within FLOAT_TOLERANCE (1e-5).
 */
export class ValidatorService {
  async validate(
    task: TaskPayload,
    result: TaskResult,
  ): Promise<{ ok: true; spotCheckMaxDiff: number } | { ok: false; reason: string }> {
    if (result.sessionId !== task.sessionId) {
      return { ok: false, reason: 'session id mismatch' };
    }
    return sharedValidate(task, result);
  }
}
