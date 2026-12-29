-- Add optional topic image metadata (JSON) to scenes.
ALTER TABLE "Scene" ADD COLUMN "image" JSONB;
