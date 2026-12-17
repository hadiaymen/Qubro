import type { TaskInfo } from '@qubro/shared';

export interface WorkflowSettings {
  minimumNodes: number;
  preparationSeconds: number;
}

export const DEFAULT_WORKFLOW_SETTINGS: WorkflowSettings = {
  minimumNodes: 1,
  preparationSeconds: 45,
};

export const WORKFLOW_LIMITS = {
  minimumNodes: { min: 1, max: 20 },
  preparationSeconds: { min: 0, max: 300 },
} as const;

export function normalizeWorkflowSettings(
  input: Partial<WorkflowSettings> | null | undefined,
): WorkflowSettings {
  const minimumNodes = Number.isFinite(input?.minimumNodes)
    ? Math.round(input!.minimumNodes!)
    : DEFAULT_WORKFLOW_SETTINGS.minimumNodes;
  const preparationSeconds = Number.isFinite(input?.preparationSeconds)
    ? Math.round(input!.preparationSeconds!)
    : DEFAULT_WORKFLOW_SETTINGS.preparationSeconds;
  return {
    minimumNodes: Math.min(
      WORKFLOW_LIMITS.minimumNodes.max,
      Math.max(WORKFLOW_LIMITS.minimumNodes.min, minimumNodes),
    ),
    preparationSeconds: Math.min(
      WORKFLOW_LIMITS.preparationSeconds.max,
      Math.max(WORKFLOW_LIMITS.preparationSeconds.min, preparationSeconds),
    ),
  };
}

export const PROCESSING_STAGES = [
  { id: 'initializing', label: 'Initializing model' },
  { id: 'analyzing', label: 'Analyzing geometry' },
  { id: 'batching', label: 'Generating workload batches' },
  { id: 'distributing', label: 'Distributing tasks' },
  { id: 'processing', label: 'Processing geometry' },
  { id: 'collecting', label: 'Collecting results' },
  { id: 'validating', label: 'Validating results' },
  { id: 'preparing', label: 'Preparing reconstruction' },
] as const;

export type ProcessingStageId = (typeof PROCESSING_STAGES)[number]['id'] | 'complete' | 'idle';

export interface ProcessingProgressInput {
  localStage: ProcessingStageId;
  tasks: TaskInfo[];
  distributedTaskCount?: number;
  collectedResultCount?: number;
  reconstructionReady?: boolean;
}

export interface ProcessingProgress {
  stage: ProcessingStageId;
  stageIndex: number;
  label: string;
  /** Actual work progress, never derived from the countdown alone. */
  percent: number;
  completedTasks: number;
  totalTasks: number;
  detail: string;
}

/**
 * Derive the visible preparation stage from real local work and backend
 * task state. The configured preparation duration is a target/countdown
 * shown separately; reaching zero never completes a stage by itself.
 */
export function deriveProcessingProgress(input: ProcessingProgressInput): ProcessingProgress {
  const tasks = input.tasks;
  const totalTasks = Math.max(tasks.length, input.distributedTaskCount ?? 0);
  const completedTasks = tasks.filter((task) => task.status === 'completed').length;
  const activeTasks = tasks.filter(
    (task) => task.status === 'assigned' || task.status === 'processing',
  ).length;
  const failedTasks = tasks.filter((task) => task.status === 'failed').length;

  if (input.reconstructionReady) {
    return {
      stage: 'complete',
      stageIndex: PROCESSING_STAGES.length,
      label: 'Reconstruction ready',
      percent: 100,
      completedTasks,
      totalTasks,
      detail: 'All distributed results were collected, validated, and reconstructed.',
    };
  }

  const local = input.localStage;
  if (local === 'initializing' || local === 'analyzing' || local === 'batching') {
    const stageIndex = PROCESSING_STAGES.findIndex((stage) => stage.id === local);
    return {
      stage: local,
      stageIndex,
      label: PROCESSING_STAGES[stageIndex].label,
      percent: [4, 10, 16][stageIndex] ?? 4,
      completedTasks,
      totalTasks,
      detail:
        local === 'initializing'
          ? 'Preparing the distributed vertex-transformation pipeline.'
          : local === 'analyzing'
            ? 'Reading mesh layout, vertex ranges, materials, and supported geometry.'
            : 'Splitting the packed vertex buffer into independently executable batches.',
    };
  }

  if (local === 'distributing' || (totalTasks > 0 && tasks.length < totalTasks)) {
    const created = tasks.length;
    const ratio = totalTasks > 0 ? created / totalTasks : 0;
    return {
      stage: 'distributing',
      stageIndex: 3,
      label: 'Distributing tasks',
      percent: Math.round(18 + ratio * 12),
      completedTasks,
      totalTasks,
      detail: totalTasks
        ? `${created} of ${totalTasks} task batches created for connected nodes.`
        : 'Creating task batches for connected nodes.',
    };
  }

  if (tasks.length > 0 && completedTasks < tasks.length) {
    const ratio = completedTasks / tasks.length;
    const collecting = completedTasks > 0;
    return {
      stage: collecting ? 'collecting' : 'processing',
      stageIndex: collecting ? 5 : 4,
      label: collecting ? 'Collecting results' : 'Processing geometry',
      percent: Math.round(30 + ratio * 50),
      completedTasks,
      totalTasks: tasks.length,
      detail: failedTasks
        ? `${completedTasks} of ${tasks.length} batches validated; ${failedTasks} failed batch(es) are being recovered by the scheduler.`
        : `${completedTasks} of ${tasks.length} batches validated${activeTasks ? `; ${activeTasks} currently executing on nodes` : ''}.`,
    };
  }

  if (tasks.length > 0 && completedTasks === tasks.length) {
    const collected = input.collectedResultCount ?? 0;
    if (local === 'collecting' && collected < tasks.length) {
      return {
        stage: 'collecting',
        stageIndex: 5,
        label: 'Collecting results',
        percent: Math.round(80 + (collected / tasks.length) * 8),
        completedTasks,
        totalTasks: tasks.length,
        detail: `${collected} of ${tasks.length} validated result payloads collected by the host.`,
      };
    }
    if (local === 'preparing') {
      return {
        stage: 'preparing',
        stageIndex: 7,
        label: 'Preparing reconstruction',
        percent: 96,
        completedTasks,
        totalTasks: tasks.length,
        detail: 'Writing validated world-space vertices back into the preserved GLB scene.',
      };
    }
    return {
      stage: 'validating',
      stageIndex: 6,
      label: 'Validating results',
      percent: 90,
      completedTasks,
      totalTasks: tasks.length,
      detail: 'Checking coverage, checksums, vertex counts, and numerical tolerance.',
    };
  }

  return {
    stage: 'idle',
    stageIndex: -1,
    label: 'Waiting to start',
    percent: 0,
    completedTasks: 0,
    totalTasks: 0,
    detail: 'Connect the required nodes, then start distributed processing.',
  };
}

export function formatCountdown(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? '+' : '';
  const absolute = Math.abs(Math.ceil(totalSeconds));
  const minutes = Math.floor(absolute / 60);
  const seconds = absolute % 60;
  return `${sign}${minutes}:${String(seconds).padStart(2, '0')}`;
}
