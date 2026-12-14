CREATE TYPE "public"."credit_movement_type" AS ENUM('CARGA', 'CONSUMO', 'REINTEGRO');--> statement-breakpoint
CREATE TYPE "public"."featured_status" AS ENUM('ACTIVO', 'SUSPENDIDO', 'FINALIZADO', 'CANCELADO');--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'featured_finished';--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'featured_cancelled';--> statement-breakpoint
CREATE TABLE "featured_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"purchased_impressions" integer NOT NULL,
	"remaining_impressions" integer NOT NULL,
	"charged_credits" integer NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"status" "featured_status" DEFAULT 'ACTIVO' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "featured_purchased_impressions_pack" CHECK ("featured_listings"."purchased_impressions" IN (100, 250, 500)),
	CONSTRAINT "featured_remaining_impressions_range" CHECK ("featured_listings"."remaining_impressions" >= 0 AND "featured_listings"."remaining_impressions" <= "featured_listings"."purchased_impressions"),
	CONSTRAINT "featured_charged_credits_positive" CHECK ("featured_listings"."charged_credits" > 0),
	CONSTRAINT "featured_clicks_non_negative" CHECK ("featured_listings"."clicks" >= 0)
);
--> statement-breakpoint
CREATE TABLE "credit_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_id" uuid NOT NULL,
	"type" "credit_movement_type" NOT NULL,
	"amount" integer NOT NULL,
	"resulting_balance" integer NOT NULL,
	"featured_id" uuid,
	"description" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "credit_movement_amount_matches_type" CHECK (("credit_movements"."type" = 'CONSUMO' AND "credit_movements"."amount" < 0) OR ("credit_movements"."type" IN ('CARGA', 'REINTEGRO') AND "credit_movements"."amount" > 0)),
	CONSTRAINT "credit_movement_resulting_balance_non_negative" CHECK ("credit_movements"."resulting_balance" >= 0)
);
--> statement-breakpoint
ALTER TABLE "agencies" ADD COLUMN "credit_balance" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "featured_listings" ADD CONSTRAINT "featured_listings_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_agency_id_agencies_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agencies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_featured_id_featured_listings_id_fk" FOREIGN KEY ("featured_id") REFERENCES "public"."featured_listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_featured_open_per_property" ON "featured_listings" USING btree ("property_id") WHERE "featured_listings"."status" IN ('ACTIVO', 'SUSPENDIDO');--> statement-breakpoint
CREATE INDEX "idx_featured_selection" ON "featured_listings" USING btree ("status","remaining_impressions","created_at");--> statement-breakpoint
CREATE INDEX "idx_credit_movements_agency_created" ON "credit_movements" USING btree ("agency_id","created_at");--> statement-breakpoint
ALTER TABLE "agencies" ADD CONSTRAINT "credit_balance_non_negative" CHECK ("agencies"."credit_balance" >= 0);