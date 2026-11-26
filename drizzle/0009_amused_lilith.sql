ALTER TABLE "businesses" ADD COLUMN "country" text DEFAULT 'BR' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "currency" text DEFAULT 'BRL' NOT NULL;--> statement-breakpoint
ALTER TABLE "proposals" ADD COLUMN "currency" text DEFAULT 'BRL' NOT NULL;