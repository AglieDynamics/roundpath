ALTER TABLE "company_updates" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "cash_flows_position_idx" ON "cash_flows" USING btree ("position_id");--> statement-breakpoint
CREATE UNIQUE INDEX "positions_converted_from_idx" ON "positions" USING btree ("converted_from_id") WHERE "positions"."converted_from_id" is not null;