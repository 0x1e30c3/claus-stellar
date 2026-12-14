CREATE TABLE "gaian_quotes" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"country" text NOT NULL,
	"fiat_amount" text NOT NULL,
	"fiat_currency" text NOT NULL,
	"settlement_units" numeric(30, 0) NOT NULL,
	"exchange_rate" text NOT NULL,
	"fees" jsonb NOT NULL,
	"beneficiary_name" text,
	"bank_name" text,
	"from_address" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gaian_orders" ADD COLUMN "send_max_units" numeric(30, 0);--> statement-breakpoint
ALTER TABLE "gaian_orders" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "gaian_orders" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "gaian_quotes_by_owner" ON "gaian_quotes" USING btree ("owner","created_at");