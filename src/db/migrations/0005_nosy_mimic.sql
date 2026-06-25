CREATE TYPE "public"."review_state" AS ENUM('none', 'disputed', 'needs_review');--> statement-breakpoint
ALTER TABLE "memories" ADD COLUMN "review_state" "review_state" DEFAULT 'none' NOT NULL;--> statement-breakpoint
-- Backfill: historical rows parked in status='needs_review' move to the new model —
-- lifecycle status returns to 'active', governance flag goes to review_state='needs_review'.
UPDATE "memories" SET "status" = 'active', "review_state" = 'needs_review' WHERE "status" = 'needs_review';