CREATE TABLE "gaian_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"quote_id" text NOT NULL,
	"country" text NOT NULL,
	"fiat_amount" text NOT NULL,
	"fiat_currency" text NOT NULL,
	"settlement_units" numeric(30, 0) NOT NULL,
	"exchange_rate" text NOT NULL,
	"fees" jsonb NOT NULL,
	"beneficiary_name" text,
	"bank_name" text,
	"deposit_address" text NOT NULL,
	"memo" text NOT NULL,
	"pay_with" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" integer NOT NULL,
	"status_label" text NOT NULL,
	"tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gaian_orders_tx_hash_unique" UNIQUE("tx_hash")
);
--> statement-breakpoint
CREATE TABLE "gaian_users" (
	"owner" text PRIMARY KEY NOT NULL,
	"gaian_user_id" text NOT NULL,
	"markets" jsonb,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gaian_users_gaian_user_id_unique" UNIQUE("gaian_user_id")
);
--> statement-breakpoint
CREATE INDEX "gaian_orders_by_owner" ON "gaian_orders" USING btree ("owner","created_at");