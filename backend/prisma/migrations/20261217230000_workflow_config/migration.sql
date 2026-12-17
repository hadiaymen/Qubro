-- QUBRO v5 workflow configuration (SPEC-V5 §1).
-- minimumNodes: connected (online/busy) nodes required before the first
-- task may be created. Default 1; 0 preserves the legacy queue-before-join
-- API behaviour. preparationSeconds: preparation-stage budget, default 45.
-- Existing sessions take the defaults.

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "minimumNodes" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "sessions" ADD COLUMN "preparationSeconds" INTEGER NOT NULL DEFAULT 45;
