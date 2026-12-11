CREATE TABLE "savings_prices" (
	"venue" text NOT NULL,
	"day" text NOT NULL,
	"price_e12" numeric(40, 0) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "savings_prices_one_a_day" ON "savings_prices" USING btree ("venue","day");