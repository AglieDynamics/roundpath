ALTER TABLE "cash_flows" ADD COLUMN "called_on" date;--> statement-breakpoint
UPDATE "cash_flows" SET "called_on" = "flow_date" WHERE "kind" = 'capital_call' AND "called_on" IS NULL;