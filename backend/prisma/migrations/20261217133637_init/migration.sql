-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('active', 'ended', 'expired');

-- CreateEnum
CREATE TYPE "NodeStatus" AS ENUM ('online', 'offline', 'busy');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('pending', 'assigned', 'processing', 'completed', 'failed', 'requeued');

-- CreateEnum
CREATE TYPE "ResourceMode" AS ENUM ('low', 'balanced', 'high');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "joinTokenHash" TEXT NOT NULL,
    "hostTokenHash" TEXT NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'active',
    "resourceMode" "ResourceMode" NOT NULL DEFAULT 'balanced',
    "modelName" TEXT,
    "vertexCount" INTEGER NOT NULL DEFAULT 0,
    "transform" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nodes" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "deviceFingerprint" TEXT NOT NULL,
    "deviceLabel" TEXT NOT NULL DEFAULT 'Unknown device',
    "deviceInfo" JSONB NOT NULL DEFAULT '{}',
    "capabilities" JSONB NOT NULL,
    "status" "NodeStatus" NOT NULL DEFAULT 'online',
    "lastHeartbeat" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tasksCompleted" INTEGER NOT NULL DEFAULT 0,
    "tasksFailed" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "nodeId" TEXT,
    "operation" TEXT NOT NULL DEFAULT 'vertex-transform',
    "vertexOffset" INTEGER NOT NULL,
    "vertexCount" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'pending',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "failedNodeIds" JSONB NOT NULL DEFAULT '[]',
    "deadline" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_results" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "vertexCount" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_code_key" ON "sessions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_joinTokenHash_key" ON "sessions"("joinTokenHash");

-- CreateIndex
CREATE INDEX "sessions_status_expiresAt_idx" ON "sessions"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "nodes_sessionId_status_idx" ON "nodes"("sessionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "nodes_sessionId_deviceFingerprint_key" ON "nodes"("sessionId", "deviceFingerprint");

-- CreateIndex
CREATE INDEX "tasks_sessionId_status_idx" ON "tasks"("sessionId", "status");

-- CreateIndex
CREATE INDEX "tasks_nodeId_status_idx" ON "tasks"("nodeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "task_results_taskId_key" ON "task_results"("taskId");

-- CreateIndex
CREATE INDEX "activity_logs_sessionId_createdAt_idx" ON "activity_logs"("sessionId", "createdAt");

-- AddForeignKey
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_results" ADD CONSTRAINT "task_results_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_results" ADD CONSTRAINT "task_results_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
