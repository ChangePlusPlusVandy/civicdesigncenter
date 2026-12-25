CREATE INDEX "game_roles_user_idx" ON "game_roles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "players_token_hash_idx" ON "players" USING btree ("token_hash");