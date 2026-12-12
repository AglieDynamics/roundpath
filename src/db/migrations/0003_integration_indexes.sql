ALTER TABLE "match_profiles" ADD COLUMN "only_with_data" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "tasks_related_idx" ON "tasks" USING btree ("workspace_id","related_type","related_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invites_open_email_idx" ON "workspace_invites" USING btree ("workspace_id",lower("email")) WHERE "workspace_invites"."accepted_at" is null;--> statement-breakpoint
CREATE INDEX "deck_link_views_visitor_idx" ON "deck_link_views" USING btree ("link_id","visitor_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "deck_links_investor_idx" ON "deck_links" USING btree ("raise_investor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "decks_file_idx" ON "decks" USING btree ("file_id");