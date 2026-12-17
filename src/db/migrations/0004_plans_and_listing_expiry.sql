CREATE TYPE "public"."pause_reason" AS ENUM('MANUAL', 'VENCIMIENTO', 'CAMBIO_DE_PLAN');--> statement-breakpoint
CREATE TYPE "public"."plan_code" AS ENUM('BASICO', 'ESTANDAR', 'PREMIUM');--> statement-breakpoint
CREATE TYPE "public"."state_change_actor" AS ENUM('VENDEDOR', 'SISTEMA');--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'listing_expiring';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'listing_expired';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'plan_change_paused';--> statement-breakpoint
CREATE TABLE "plans" (
	"code" "plan_code" PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"listing_quota" integer NOT NULL,
	"listing_duration_days" integer NOT NULL,
	"monthly_price" numeric(12, 2) DEFAULT '0' NOT NULL,
	"currency" "currency" DEFAULT 'ARS' NOT NULL,
	CONSTRAINT "plan_quota_positive" CHECK ("plans"."listing_quota" > 0),
	CONSTRAINT "plan_duration_positive" CHECK ("plans"."listing_duration_days" > 0),
	CONSTRAINT "plan_price_not_negative" CHECK ("plans"."monthly_price" >= 0)
);
--> statement-breakpoint
-- The catalogue. Written here (and not only by the seed) so that the
-- agencies.plan_code foreign key below has something to point at.
INSERT INTO "plans" ("code", "name", "listing_quota", "listing_duration_days", "monthly_price", "currency") VALUES
	('BASICO', 'Básico', 5, 30, 0, 'ARS'),
	('ESTANDAR', 'Estándar', 20, 60, 25000, 'ARS'),
	('PREMIUM', 'Premium', 50, 90, 60000, 'ARS')
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
CREATE TABLE "plan_change_paused_properties" (
	"plan_change_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	CONSTRAINT "plan_change_paused_properties_plan_change_id_property_id_pk" PRIMARY KEY("plan_change_id","property_id")
);
--> statement-breakpoint
CREATE TABLE "plan_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_id" uuid NOT NULL,
	"previous_plan_code" "plan_code" NOT NULL,
	"new_plan_code" "plan_code" NOT NULL,
	"paused_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "plan_actually_changes" CHECK ("plan_changes"."previous_plan_code" <> "plan_changes"."new_plan_code"),
	CONSTRAINT "paused_count_not_negative" CHECK ("plan_changes"."paused_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "agencies" ADD COLUMN "plan_code" "plan_code" DEFAULT 'BASICO' NOT NULL;--> statement-breakpoint
ALTER TABLE "agencies" ADD COLUMN "plan_since" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "pause_reason" "pause_reason";--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "published_at" timestamp;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "expiry_notice_for" timestamp;--> statement-breakpoint
ALTER TABLE "property_state_history" ADD COLUMN "actor" "state_change_actor" DEFAULT 'VENDEDOR' NOT NULL;--> statement-breakpoint
ALTER TABLE "property_state_history" ADD COLUMN "reason" "pause_reason";--> statement-breakpoint
-- === Backfill of the existing data (nothing is deleted) =====================
-- 1. Each agency gets the SMALLEST plan whose quota fits its current active
--    listings (PUBLICADA + RESERVADA); if none fits, PREMIUM. An agency left
--    above its quota keeps every listing, it just can't publish more.
UPDATE "agencies" AS a SET
	"plan_code" = COALESCE(
		(SELECT p."code" FROM "plans" p
		 WHERE p."listing_quota" >= (
			SELECT count(*) FROM "properties" pr
			WHERE pr."agency_id" = a."id" AND pr."status" IN ('PUBLICADA', 'RESERVADA'))
		 ORDER BY p."listing_quota" ASC
		 LIMIT 1),
		'PREMIUM'),
	"plan_since" = now();--> statement-breakpoint
-- 2. When each listing was last published: the last move to PUBLICADA of its
--    audit log (or its creation, for rows without one).
UPDATE "properties" AS pr SET "published_at" = COALESCE(
	(SELECT max(h."created_at") FROM "property_state_history" h
	 WHERE h."property_id" = pr."id" AND h."new_state" = 'PUBLICADA'),
	pr."created_at")
WHERE pr."status" <> 'BORRADOR';--> statement-breakpoint
-- 3. Every PUBLICADA listing expires counting from TODAY (the day of the
--    migration) with the duration of its agency's plan: nobody loses a listing
--    the moment the feature goes live.
UPDATE "properties" AS pr SET "expires_at" = date_trunc('second', now()) + make_interval(days => p."listing_duration_days")
FROM "agencies" a JOIN "plans" p ON p."code" = a."plan_code"
WHERE a."id" = pr."agency_id" AND pr."status" = 'PUBLICADA';--> statement-breakpoint
-- 4. The pauses that already exist were made by hand.
UPDATE "properties" SET "pause_reason" = 'MANUAL' WHERE "status" = 'PAUSADA';--> statement-breakpoint
UPDATE "property_state_history" SET "reason" = 'MANUAL' WHERE "new_state" = 'PAUSADA';--> statement-breakpoint
-- =============================================================================
ALTER TABLE "plan_change_paused_properties" ADD CONSTRAINT "plan_change_paused_properties_plan_change_id_plan_changes_id_fk" FOREIGN KEY ("plan_change_id") REFERENCES "public"."plan_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_change_paused_properties" ADD CONSTRAINT "plan_change_paused_properties_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_changes" ADD CONSTRAINT "plan_changes_agency_id_agencies_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agencies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_changes" ADD CONSTRAINT "plan_changes_previous_plan_code_plans_code_fk" FOREIGN KEY ("previous_plan_code") REFERENCES "public"."plans"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_changes" ADD CONSTRAINT "plan_changes_new_plan_code_plans_code_fk" FOREIGN KEY ("new_plan_code") REFERENCES "public"."plans"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_plan_changes_agency_created" ON "plan_changes" USING btree ("agency_id","created_at");--> statement-breakpoint
ALTER TABLE "agencies" ADD CONSTRAINT "agencies_plan_code_plans_code_fk" FOREIGN KEY ("plan_code") REFERENCES "public"."plans"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_agencies_plan_code" ON "agencies" USING btree ("plan_code");--> statement-breakpoint
CREATE INDEX "idx_properties_status_expires_at" ON "properties" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "idx_properties_agency_status" ON "properties" USING btree ("agency_id","status");--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "expires_at_only_when_published" CHECK (("properties"."status" = 'PUBLICADA') = ("properties"."expires_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "pause_reason_only_when_paused" CHECK (("properties"."status" = 'PAUSADA') = ("properties"."pause_reason" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "property_state_history" ADD CONSTRAINT "reason_only_for_pauses" CHECK (("property_state_history"."new_state" = 'PAUSADA') = ("property_state_history"."reason" IS NOT NULL));