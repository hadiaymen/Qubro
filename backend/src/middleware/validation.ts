import type { NextFunction, Request, Response } from 'express';
import {
  MAX_MINIMUM_NODES,
  MAX_PREPARATION_SECONDS,
  MIN_MINIMUM_NODES,
  MIN_PREPARATION_SECONDS,
} from '@qubro/shared';
import { z } from 'zod';
import { ApiError } from './errors.js';

/**
 * Validate req.body against a Zod schema. On failure responds 400 with the
 * first issue per field; on success replaces req.body with the parsed value.
 */
export function validateBody<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      next(ApiError.badRequest(`invalid request body: ${issues.join('; ')}`));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

/** Shared Zod schemas for request bodies. */

export const transformDescriptorSchema = z
  .object({
    type: z.enum(['scale', 'rotate', 'translate', 'custom-matrix']),
    scale: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
    rotate: z
      .object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() })
      .optional(),
    translate: z
      .tuple([z.number().finite(), z.number().finite(), z.number().finite()])
      .optional(),
    matrix: z.array(z.number().finite()).length(16).optional(),
  })
  .superRefine((d, ctx) => {
    // Mirror shared validateTransformDescriptor so bad descriptors fail fast.
    const need = (cond: boolean, message: string): void => {
      if (!cond) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    };
    if (d.type === 'scale') need(!!d.scale, 'scale transform needs scale [sx, sy, sz]');
    if (d.type === 'rotate') need(!!d.rotate, 'rotate transform needs rotate {x, y, z}');
    if (d.type === 'translate')
      need(!!d.translate, 'translate transform needs translate [tx, ty, tz]');
    if (d.type === 'custom-matrix')
      need(!!d.matrix, 'custom-matrix transform needs matrix (16 numbers)');
  });

export const capabilitiesSchema = z.object({
  webWorker: z.boolean(),
  webAssembly: z.boolean(),
  webGpu: z.boolean(),
  hardwareConcurrency: z.number().int().min(1).max(1024).nullable(),
  deviceMemoryGb: z.number().min(0).max(1024).nullable(),
  batteryLevel: z.number().min(0).max(1).nullable(),
  batteryCharging: z.boolean().nullable(),
  online: z.boolean(),
});

/**
 * SPEC-V5 workflow config. minimumNodes 0 is the legacy queue-before-join
 * opt-out (the host UI offers 1..MAX); preparationSeconds is the
 * preparation-stage budget. Ranges live in @qubro/shared.
 */
const minimumNodesSchema = z.number().int().min(MIN_MINIMUM_NODES).max(MAX_MINIMUM_NODES);
const preparationSecondsSchema = z
  .number()
  .int()
  .min(MIN_PREPARATION_SECONDS)
  .max(MAX_PREPARATION_SECONDS);

export const createSessionSchema = z.object({
  resourceMode: z.enum(['low', 'balanced', 'high']).optional(),
  modelName: z.string().min(1).max(200).optional(),
  vertexCount: z.number().int().min(0).max(10_000_000).optional(),
  transform: transformDescriptorSchema.optional(),
  minimumNodes: minimumNodesSchema.optional(),
  preparationSeconds: preparationSecondsSchema.optional(),
});

/** PATCH /api/sessions/:id/workflow — at least one field must be present. */
export const updateWorkflowSchema = z
  .object({
    minimumNodes: minimumNodesSchema.optional(),
    preparationSeconds: preparationSecondsSchema.optional(),
    resourceMode: z.enum(['low', 'balanced', 'high']).optional(),
  })
  .refine(
    (d) =>
      d.minimumNodes !== undefined ||
      d.preparationSeconds !== undefined ||
      d.resourceMode !== undefined,
    {
      message: 'provide minimumNodes, preparationSeconds and/or resourceMode',
    },
  );

export const joinSessionSchema = z.object({
  joinToken: z.string().min(10).max(200),
  deviceFingerprint: z.string().min(1).max(200),
  deviceLabel: z.string().min(1).max(200).optional(),
  // Free-form device metadata, but bounded: it is stored as JSON, so an
  // unbounded record is a DB-fill vector within the body-size limit.
  deviceInfo: z
    .object({
      browser: z.string().max(80).nullable(),
      browserVersion: z.string().max(40).nullable(),
      operatingSystem: z.string().max(80).nullable(),
      platform: z.string().max(80).nullable(),
      deviceType: z.enum(['mobile', 'tablet', 'desktop', 'unknown']),
      networkType: z.string().max(40).nullable(),
      language: z.string().max(40).nullable(),
      timezone: z.string().max(80).nullable(),
      screen: z
        .object({
          width: z.number().int().min(0).max(100_000),
          height: z.number().int().min(0).max(100_000),
          pixelRatio: z.number().finite().min(0).max(20),
        })
        .nullable(),
    })
    .optional(),
  capabilities: capabilitiesSchema,
});

// Vertex payload caps aligned with the 10 MB JSON body / socket buffer
// limits: base64 Float32 data is 16 chars per vertex, so 500k vertices
// is an 8M-char payload — the largest that can actually be transported.
// (Scheduler RESOURCE_LIMITS keep real batches far below this.)
const MAX_TASK_VERTICES = 500_000;
const MAX_TASK_DATA_CHARS = 8_000_000;

export const createTaskSchema = z.object({
  sessionId: z.string().min(1),
  operation: z.literal('vertex-transform').optional(),
  vertexOffset: z.number().int().min(0).max(100_000_000),
  vertexCount: z.number().int().min(1).max(MAX_TASK_VERTICES),
  transform: transformDescriptorSchema,
  data: z.string().min(1).max(MAX_TASK_DATA_CHARS),
});

export const claimTaskSchema = z.object({
  nodeId: z.string().min(1),
  joinToken: z.string().min(10).max(200),
});

export const submitResultSchema = z.object({
  nodeId: z.string().min(1),
  joinToken: z.string().min(10).max(200),
  vertexCount: z.number().int().min(1).max(MAX_TASK_VERTICES),
  checksum: z.string().regex(/^[0-9a-f]{64}$/i, 'checksum must be a SHA-256 hex string'),
  data: z.string().min(1).max(MAX_TASK_DATA_CHARS),
});

export const heartbeatSchema = z.object({
  joinToken: z.string().min(10).max(200),
});

export const nodeActionSchema = z.object({
  joinToken: z.string().min(10).max(200).optional(),
  hostToken: z.string().min(10).max(200).optional(),
});

/**
 * Socket.IO payload schemas. Socket payloads were previously trusted by
 * type assertion only: a malformed result payload counted as an invalid
 * result (node penalised, task requeued) and a negative heartbeat
 * latency distorted scheduler scoring. The gateway validates with these
 * before touching any service.
 */
export const socketClaimSchema = z.object({
  taskId: z.string().min(1).max(200),
  joinToken: z.string().min(10).max(200),
});

export const socketSubmitResultSchema = z.object({
  taskId: z.string().min(1).max(200),
  joinToken: z.string().min(10).max(200),
  vertexCount: z.number().int().min(1).max(MAX_TASK_VERTICES),
  checksum: z.string().regex(/^[0-9a-f]{64}$/i, 'checksum must be a SHA-256 hex string'),
  data: z.string().min(1).max(MAX_TASK_DATA_CHARS),
});

export const socketHeartbeatSchema = z
  .object({
    latencyMs: z.number().finite().min(0).max(60_000).optional(),
  })
  .optional();

export const socketFailTaskSchema = z.object({
  taskId: z.string().min(1).max(200),
  joinToken: z.string().min(10).max(200),
  reason: z.string().min(1).max(500).optional(),
});

export const socketProgressSchema = z.object({
  taskId: z.string().min(1).max(200),
  progress: z.number().finite().min(0).max(1),
});
