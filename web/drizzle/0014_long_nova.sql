CREATE TABLE "escrows" (
	"id" text PRIMARY KEY NOT NULL,
	"invoice_id" text NOT NULL,
	"owner" text NOT NULL,
	"contract_id" text,
	"buyer" text NOT NULL,
	"merchant" text NOT NULL,
	"amount_minor" numeric(20, 0) NOT NULL,
	"status" text NOT NULL,
	"last_tx" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "escrows_invoice_id_unique" UNIQUE("invoice_id"),
	CONSTRAINT "escrows_contract_id_unique" UNIQUE("contract_id")
);
--> statement-breakpoint
CREATE TABLE "stellar_accounts" (
	"owner" text PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"rules_hash" text NOT NULL,
	"activation_tx" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stellar_accounts_address_unique" UNIQUE("address")
);
--> statement-breakpoint
CREATE TABLE "stellar_sync" (
	"id" text PRIMARY KEY NOT NULL,
	"cursor" text,
	"last_ledger" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "fx" jsonb;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "payer_address" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "rail" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "tx_hash" text;--> statement-breakpoint
CREATE INDEX "escrows_by_owner" ON "escrows" USING btree ("owner","created_at");