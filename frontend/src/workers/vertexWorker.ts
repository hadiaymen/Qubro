import { executeTask } from '../utils/executor';
import type { TaskPayload } from '@qubro/shared';

/**
 * Web Worker executor for mobile/desktop nodes.
 * Runs the shared vertex-transform off the UI thread and posts the result back.
 * Only the whitelisted `vertex-transform` operation runs here — no arbitrary code.
 */
self.onmessage = async (e: MessageEvent<{ task: TaskPayload; nodeId: string }>) => {
  const { task, nodeId } = e.data;
  try {
    const result = await executeTask(task, nodeId);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({ ok: false, taskId: task.taskId, error: (err as Error).message });
  }
};
