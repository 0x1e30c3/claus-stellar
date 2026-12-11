CREATE TABLE "grow_moves" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"address" text NOT NULL,
	"pool" text NOT NULL,
	"asset" text NOT NULL,
	"kind" text NOT NULL,
	"units" numeric(30, 0) NOT NULL,
	"b_tokens" numeric(30, 0) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "grow_moves_by_owner" ON "grow_moves" USING btree ("owner","pool","created_at");