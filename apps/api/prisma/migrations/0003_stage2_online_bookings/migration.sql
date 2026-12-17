-- Stage 2: Online Bookings, Multi-Room Booking Groups, Gateway Attempts, Refunds & Immutable Payment Events
-- Strictly additive migration compatible with Phase 1 (0001_init) and Phase 2 (0002_reception_hotel_core).

-- Enable btree_gist for database-level non-overlapping room stay exclusion constraint
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Extend BookingStatus safely via enum type replacement so PENDING_PAYMENT can be referenced
-- immediately in indexes, CHECK constraints, and exclusion predicates within this single transaction.
CREATE TYPE "BookingStatus_new" AS ENUM (
  'RESERVED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW',
  'PENDING_PAYMENT'
);

DROP INDEX IF EXISTS "bookings_property_id_room_id_status_check_in_date_check_out_idx";

ALTER TABLE "bookings" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "bookings"
  ALTER COLUMN "status" TYPE "BookingStatus_new"
  USING ("status"::text::"BookingStatus_new");
ALTER TYPE "BookingStatus" RENAME TO "BookingStatus_old";
ALTER TYPE "BookingStatus_new" RENAME TO "BookingStatus";
DROP TYPE "BookingStatus_old";
ALTER TABLE "bookings" ALTER COLUMN "status" SET DEFAULT 'RESERVED';

CREATE INDEX "bookings_property_id_room_id_status_check_in_date_check_out_idx"
  ON "bookings"("property_id", "room_id", "status", "check_in_date", "check_out_date");

-- Create Stage 2 Enums
CREATE TYPE "BookingSource" AS ENUM ('STAFF', 'ONLINE_WEB');

CREATE TYPE "BookingPaymentStatus" AS ENUM (
  'PENDING',
  'ORDER_CREATION_UNCERTAIN',
  'VERIFIED',
  'FAILED',
  'EXPIRED',
  'REFUND_REQUIRED',
  'REFUNDED'
);

CREATE TYPE "BookingPaymentRefundStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED');

CREATE TYPE "BookingPaymentEventType" AS ENUM (
  'ORDER_RESERVED',
  'ORDER_CREATED',
  'ORDER_CREATION_FAILED',
  'ORDER_CREATION_UNCERTAIN',
  'ORDER_RECOVERED',
  'CALLBACK_VERIFIED',
  'CALLBACK_FAILED',
  'HOLD_EXPIRED',
  'LATE_PAYMENT_REFUND_REQUIRED',
  'DUPLICATE_PAYMENT_REFUND_REQUIRED',
  'AMOUNT_MISMATCH_REFUND_REQUIRED',
  'CANCELLATION_REFUND_REQUIRED',
  'BOOKING_MARKED_NO_SHOW',
  'REFUND_INITIATED',
  'REFUND_CONFIRMED',
  'REFUND_FAILED',
  'REFUND_UNCERTAIN',
  'REFUND_AMOUNT_MISMATCH'
);

-- CreateTable: booking_groups
CREATE TABLE "booking_groups" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "group_reference" VARCHAR(40) NOT NULL,
    "guest_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "lookup_token_hash" VARCHAR(128) NOT NULL,
    "room_count" INTEGER NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_groups_pkey" PRIMARY KEY ("id")
);

-- AlterTable: bookings
ALTER TABLE "bookings"
  ALTER COLUMN "created_by_user_id" DROP NOT NULL,
  ADD COLUMN "booking_source" "BookingSource" NOT NULL DEFAULT 'STAFF',
  ADD COLUMN "booking_group_id" UUID,
  ADD COLUMN "payment_expires_at" TIMESTAMP(3);

-- CreateTable: booking_payment_attempts
CREATE TABLE "booking_payment_attempts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "booking_group_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "provider_order_id" VARCHAR(120),
    "provider_payment_id" VARCHAR(120),
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "captured_amount" DECIMAL(12,2),
    "captured_currency" VARCHAR(10),
    "refunded_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "BookingPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "failure_reason" VARCHAR(255),
    "refund_reason" VARCHAR(255),
    "verified_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable: booking_payment_refunds
CREATE TABLE "booking_payment_refunds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "booking_group_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "refund_provider_id" VARCHAR(120),
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "status" "BookingPaymentRefundStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(255) NOT NULL,
    "requested_by_user_id" UUID NOT NULL,
    "confirmed_at" TIMESTAMP(3),
    "failure_reason" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable: booking_payment_events (append-only immutable ledger)
CREATE TABLE "booking_payment_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "booking_group_id" UUID NOT NULL,
    "attempt_id" UUID,
    "event_type" "BookingPaymentEventType" NOT NULL,
    "provider" VARCHAR(40),
    "provider_event_id" VARCHAR(120),
    "amount" DECIMAL(12,2),
    "currency" VARCHAR(10),
    "payload_summary" JSONB,
    "actor_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_payment_events_pkey" PRIMARY KEY ("id")
);

-- Standard & Composite Indexes
CREATE UNIQUE INDEX "booking_groups_property_id_group_reference_key" ON "booking_groups"("property_id", "group_reference");
CREATE UNIQUE INDEX "booking_groups_property_id_idempotency_key_key" ON "booking_groups"("property_id", "idempotency_key");
CREATE UNIQUE INDEX "booking_groups_id_organization_id_property_id_key" ON "booking_groups"("id", "organization_id", "property_id");
CREATE INDEX "booking_groups_organization_id_guest_id_idx" ON "booking_groups"("organization_id", "guest_id");

CREATE INDEX "bookings_property_id_booking_group_id_idx" ON "bookings"("property_id", "booking_group_id");
CREATE INDEX "bookings_pending_expiry_idx"
  ON "bookings"("status", "payment_expires_at")
  WHERE "status" = 'PENDING_PAYMENT';

CREATE UNIQUE INDEX "booking_payment_attempts_property_id_idempotency_key_key" ON "booking_payment_attempts"("property_id", "idempotency_key");
CREATE UNIQUE INDEX "booking_payment_attempts_id_organization_id_property_id_key" ON "booking_payment_attempts"("id", "organization_id", "property_id");
CREATE INDEX "booking_payment_attempts_booking_group_id_created_at_idx" ON "booking_payment_attempts"("booking_group_id", "created_at");

CREATE UNIQUE INDEX "booking_payment_refunds_property_id_idempotency_key_key" ON "booking_payment_refunds"("property_id", "idempotency_key");
CREATE INDEX "booking_payment_refunds_attempt_id_created_at_idx" ON "booking_payment_refunds"("attempt_id", "created_at");

CREATE INDEX "booking_payment_events_booking_group_id_created_at_idx" ON "booking_payment_events"("booking_group_id", "created_at");
CREATE INDEX "booking_payment_events_attempt_id_created_at_idx" ON "booking_payment_events"("attempt_id", "created_at");

-- Partial Unique Indexes (Concurrency, Idempotency & Replay Protection)
CREATE UNIQUE INDEX "booking_payment_attempts_active_order_per_group_uidx"
  ON "booking_payment_attempts"("booking_group_id")
  WHERE "status" IN ('PENDING', 'ORDER_CREATION_UNCERTAIN');

CREATE UNIQUE INDEX "booking_payment_attempts_one_verified_per_group_uidx"
  ON "booking_payment_attempts"("booking_group_id")
  WHERE "status" = 'VERIFIED';

CREATE UNIQUE INDEX "booking_payment_attempts_provider_order_uidx"
  ON "booking_payment_attempts"("provider", "provider_order_id")
  WHERE "provider_order_id" IS NOT NULL;

CREATE UNIQUE INDEX "booking_payment_attempts_provider_payment_uidx"
  ON "booking_payment_attempts"("provider", "provider_payment_id")
  WHERE "provider_payment_id" IS NOT NULL;

CREATE UNIQUE INDEX "booking_payment_refunds_provider_refund_uidx"
  ON "booking_payment_refunds"("provider", "refund_provider_id")
  WHERE "refund_provider_id" IS NOT NULL;

CREATE UNIQUE INDEX "booking_payment_events_provider_event_uidx"
  ON "booking_payment_events"("provider", "provider_event_id")
  WHERE "provider" IS NOT NULL AND "provider_event_id" IS NOT NULL;

-- Foreign Keys (Same-Organization & Same-Property Isolation)
ALTER TABLE "booking_groups" ADD CONSTRAINT "booking_groups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_groups" ADD CONSTRAINT "booking_groups_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_groups" ADD CONSTRAINT "booking_groups_guest_id_organization_id_fkey" FOREIGN KEY ("guest_id", "organization_id") REFERENCES "guests"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_booking_group_id_organization_id_property_id_fkey" FOREIGN KEY ("booking_group_id", "organization_id", "property_id") REFERENCES "booking_groups"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_payment_attempts" ADD CONSTRAINT "booking_payment_attempts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_attempts" ADD CONSTRAINT "booking_payment_attempts_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_attempts" ADD CONSTRAINT "booking_payment_attempts_booking_group_id_organization_id_pr_fkey" FOREIGN KEY ("booking_group_id", "organization_id", "property_id") REFERENCES "booking_groups"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_payment_refunds" ADD CONSTRAINT "booking_payment_refunds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_refunds" ADD CONSTRAINT "booking_payment_refunds_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_refunds" ADD CONSTRAINT "booking_payment_refunds_booking_group_id_organization_id_pro_fkey" FOREIGN KEY ("booking_group_id", "organization_id", "property_id") REFERENCES "booking_groups"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_refunds" ADD CONSTRAINT "booking_payment_refunds_attempt_id_organization_id_property__fkey" FOREIGN KEY ("attempt_id", "organization_id", "property_id") REFERENCES "booking_payment_attempts"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_refunds" ADD CONSTRAINT "booking_payment_refunds_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_payment_events" ADD CONSTRAINT "booking_payment_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_events" ADD CONSTRAINT "booking_payment_events_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_events" ADD CONSTRAINT "booking_payment_events_booking_group_id_organization_id_prop_fkey" FOREIGN KEY ("booking_group_id", "organization_id", "property_id") REFERENCES "booking_groups"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_events" ADD CONSTRAINT "booking_payment_events_attempt_id_organization_id_property_i_fkey" FOREIGN KEY ("attempt_id", "organization_id", "property_id") REFERENCES "booking_payment_attempts"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "booking_payment_events" ADD CONSTRAINT "booking_payment_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Database CHECK & Exclusion Constraints
ALTER TABLE "booking_groups"
  ADD CONSTRAINT "booking_groups_room_count_positive" CHECK ("room_count" >= 1),
  ADD CONSTRAINT "booking_groups_total_amount_positive" CHECK ("total_amount" > 0);

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_source_actor_check" CHECK (
    ("booking_source" = 'STAFF' AND "created_by_user_id" IS NOT NULL AND "booking_group_id" IS NULL)
    OR
    ("booking_source" = 'ONLINE_WEB' AND "created_by_user_id" IS NULL AND "booking_group_id" IS NOT NULL)
  ),
  ADD CONSTRAINT "bookings_pending_expiry_check" CHECK (
    "status" <> 'PENDING_PAYMENT' OR "payment_expires_at" IS NOT NULL
  ),
  ADD CONSTRAINT "bookings_no_room_overlap_excl"
  EXCLUDE USING gist (
    "room_id" WITH =,
    daterange("check_in_date", "check_out_date", '[)') WITH &&
  )
  WHERE ("status" IN ('RESERVED', 'CHECKED_IN', 'PENDING_PAYMENT'));

ALTER TABLE "booking_payment_attempts"
  ADD CONSTRAINT "booking_payment_attempts_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "booking_payment_attempts_captured_positive" CHECK ("captured_amount" IS NULL OR "captured_amount" > 0),
  ADD CONSTRAINT "booking_payment_attempts_refund_bounds_check" CHECK (
    "refunded_amount" >= 0
    AND ("captured_amount" IS NULL OR "refunded_amount" <= "captured_amount")
  ),
  ADD CONSTRAINT "booking_payment_attempts_captured_fields_check" CHECK (
    "status" NOT IN ('VERIFIED', 'REFUND_REQUIRED', 'REFUNDED')
    OR (
      "provider_payment_id" IS NOT NULL
      AND "verified_at" IS NOT NULL
      AND "captured_amount" IS NOT NULL
      AND "captured_amount" > 0
      AND "captured_currency" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "booking_payment_attempts_refunded_fields_check" CHECK (
    "status" <> 'REFUNDED'
    OR (
      "captured_amount" IS NOT NULL
      AND "refunded_amount" = "captured_amount"
      AND "refunded_at" IS NOT NULL
    )
  );

ALTER TABLE "booking_payment_refunds"
  ADD CONSTRAINT "booking_payment_refunds_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "booking_payment_refunds_confirmed_fields_check" CHECK (
    "status" <> 'CONFIRMED'
    OR ("refund_provider_id" IS NOT NULL AND "confirmed_at" IS NOT NULL)
  );

ALTER TABLE "booking_payment_events"
  ADD CONSTRAINT "booking_payment_events_provider_event_check" CHECK (
    "provider_event_id" IS NULL
    OR (
      "provider" IS NOT NULL
      AND length(btrim("provider")) > 0
      AND length(btrim("provider_event_id")) > 0
    )
  );

-- Database-level immutability trigger on booking_payment_events
CREATE OR REPLACE FUNCTION prevent_booking_payment_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'booking_payment_events is append-only and immutable (operation % rejected)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "booking_payment_events_immutable_trg"
  BEFORE UPDATE OR DELETE ON "booking_payment_events"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_booking_payment_event_mutation();
