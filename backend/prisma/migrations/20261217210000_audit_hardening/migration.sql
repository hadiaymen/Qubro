-- QUBRO v2 backend audit hardening.
-- 1. Task timing columns (assignedAt/startedAt) for measured execution
--    time / performance metrics (SPEC-V2 Phase 6).
-- 2. task_results.nodeId becomes nullable with ON DELETE SET NULL so
--    removing a node no longer cascade-deletes its validated results.
-- 3. Index for the heartbeat sweeper's stale-node scan.

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN "assignedAt" TIMESTAMP(3);
ALTER TABLE "tasks" ADD COLUMN "startedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "task_results" ALTER COLUMN "nodeId" DROP NOT NULL;

-- DropForeignKey
ALTER TABLE "task_results" DROP CONSTRAINT "task_results_nodeId_fkey";

-- AddForeignKey
ALTER TABLE "task_results" ADD CONSTRAINT "task_results_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "nodes_status_lastHeartbeat_idx" ON "nodes"("status", "lastHeartbeat");
