CREATE TABLE "grow_snapshots" (
	"owner" text NOT NULL,
	"pool" text NOT NULL,
	"day" text NOT NULL,
	"value_units" numeric(30, 0) NOT NULL,
	"principal_units" numeric(30, 0) NOT NULL,
	"apr_bps" integer NOT NULL,
	"utilization_bps" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "grow_moves" ADD COLUMN "pot" text;--> statement-breakpoint
CREATE UNIQUE INDEX "grow_snapshots_one_a_day" ON "grow_snapshots" USING btree ("owner","pool","day");