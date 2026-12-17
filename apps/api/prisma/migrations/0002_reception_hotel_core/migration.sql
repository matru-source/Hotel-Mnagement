-- CreateEnum
CREATE TYPE "RoomOccupancyStatus" AS ENUM ('VACANT', 'OCCUPIED', 'OUT_OF_SERVICE');

-- CreateEnum
CREATE TYPE "RoomCleaningStatus" AS ENUM ('CLEAN', 'DIRTY', 'IN_PROGRESS', 'INSPECTED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('RESERVED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "FolioStatus" AS ENUM ('OPEN', 'SETTLED', 'CLOSED_WITH_BALANCE');

-- CreateEnum
CREATE TYPE "FolioChargeSource" AS ENUM ('ROOM_NIGHT', 'MANUAL_CHARGE', 'ADJUSTMENT', 'ROOM_QR_FOOD');

-- CreateEnum
CREATE TYPE "PaymentTransactionType" AS ENUM ('PAYMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_WALLET', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('COMPLETED', 'VOIDED');

-- CreateTable
CREATE TABLE "room_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(255),
    "base_rate" DECIMAL(12,2) NOT NULL,
    "max_occupancy" INTEGER NOT NULL DEFAULT 2,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "room_number" VARCHAR(30) NOT NULL,
    "floor" VARCHAR(20),
    "occupancy_status" "RoomOccupancyStatus" NOT NULL DEFAULT 'VACANT',
    "cleaning_status" "RoomCleaningStatus" NOT NULL DEFAULT 'CLEAN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_cleaning_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "previous_status" "RoomCleaningStatus" NOT NULL,
    "new_status" "RoomCleaningStatus" NOT NULL,
    "updated_by_user_id" UUID NOT NULL,
    "notes" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_cleaning_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "first_name" VARCHAR(80) NOT NULL,
    "last_name" VARCHAR(80) NOT NULL,
    "email" VARCHAR(150),
    "phone" VARCHAR(40),
    "id_type" VARCHAR(40),
    "id_number_last4" VARCHAR(8),
    "nationality" VARCHAR(80),
    "address" VARCHAR(255),
    "notes" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "booking_number" VARCHAR(40) NOT NULL,
    "guest_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'RESERVED',
    "check_in_date" DATE NOT NULL,
    "check_out_date" DATE NOT NULL,
    "checked_in_at" TIMESTAMP(3),
    "checked_out_at" TIMESTAMP(3),
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "nightly_rate" DECIMAL(12,2) NOT NULL,
    "special_requests" VARCHAR(500),
    "created_by_user_id" UUID NOT NULL,
    "checked_in_by_user_id" UUID,
    "checked_out_by_user_id" UUID,
    "cancelled_by_user_id" UUID,
    "cancellation_reason" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_folios" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "folio_number" VARCHAR(40) NOT NULL,
    "status" "FolioStatus" NOT NULL DEFAULT 'OPEN',
    "currency" VARCHAR(10) NOT NULL,
    "balance_snapshot" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "checkout_override_reason" VARCHAR(255),
    "checkout_override_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_folios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "folio_line_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "folio_id" UUID NOT NULL,
    "source_type" "FolioChargeSource" NOT NULL,
    "source_reference_id" VARCHAR(100),
    "service_date" DATE,
    "description" VARCHAR(255) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_amount" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "posted_by_user_id" UUID NOT NULL,
    "is_voided" BOOLEAN NOT NULL DEFAULT false,
    "voided_by_user_id" UUID,
    "voided_at" TIMESTAMP(3),
    "void_reason" VARCHAR(255),
    "reversal_of_item_id" UUID,
    "posted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "folio_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "folio_id" UUID NOT NULL,
    "receipt_number" VARCHAR(40) NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "transaction_type" "PaymentTransactionType" NOT NULL DEFAULT 'PAYMENT',
    "parent_payment_id" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'COMPLETED',
    "reference_number" VARCHAR(100),
    "notes" VARCHAR(255),
    "received_by_user_id" UUID NOT NULL,
    "voided_by_user_id" UUID,
    "voided_at" TIMESTAMP(3),
    "void_reason" VARCHAR(255),
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "room_types_organization_id_property_id_idx" ON "room_types"("organization_id", "property_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_types_property_id_code_key" ON "room_types"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "room_types_id_organization_id_property_id_key" ON "room_types"("id", "organization_id", "property_id");

-- CreateIndex
CREATE INDEX "rooms_property_id_occupancy_status_cleaning_status_idx" ON "rooms"("property_id", "occupancy_status", "cleaning_status");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_property_id_room_number_key" ON "rooms"("property_id", "room_number");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_id_organization_id_property_id_key" ON "rooms"("id", "organization_id", "property_id");

-- CreateIndex
CREATE INDEX "room_cleaning_logs_room_id_created_at_idx" ON "room_cleaning_logs"("room_id", "created_at");

-- CreateIndex
CREATE INDEX "room_cleaning_logs_organization_id_property_id_idx" ON "room_cleaning_logs"("organization_id", "property_id");

-- CreateIndex
CREATE INDEX "guests_organization_id_phone_idx" ON "guests"("organization_id", "phone");

-- CreateIndex
CREATE INDEX "guests_organization_id_last_name_first_name_idx" ON "guests"("organization_id", "last_name", "first_name");

-- CreateIndex
CREATE UNIQUE INDEX "guests_id_organization_id_key" ON "guests"("id", "organization_id");

-- CreateIndex
CREATE INDEX "bookings_property_id_room_id_status_check_in_date_check_out_idx" ON "bookings"("property_id", "room_id", "status", "check_in_date", "check_out_date");

-- CreateIndex
CREATE INDEX "bookings_organization_id_guest_id_idx" ON "bookings"("organization_id", "guest_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_property_id_booking_number_key" ON "bookings"("property_id", "booking_number");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_id_organization_id_property_id_key" ON "bookings"("id", "organization_id", "property_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_folios_booking_id_key" ON "room_folios"("booking_id");

-- CreateIndex
CREATE INDEX "room_folios_property_id_status_idx" ON "room_folios"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "room_folios_property_id_folio_number_key" ON "room_folios"("property_id", "folio_number");

-- CreateIndex
CREATE UNIQUE INDEX "room_folios_booking_id_organization_id_property_id_key" ON "room_folios"("booking_id", "organization_id", "property_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_folios_id_organization_id_property_id_key" ON "room_folios"("id", "organization_id", "property_id");

-- CreateIndex
CREATE INDEX "folio_line_items_folio_id_posted_at_idx" ON "folio_line_items"("folio_id", "posted_at");

-- CreateIndex
CREATE INDEX "folio_line_items_organization_id_property_id_idx" ON "folio_line_items"("organization_id", "property_id");

-- CreateIndex
CREATE INDEX "payments_folio_id_paid_at_idx" ON "payments"("folio_id", "paid_at");

-- CreateIndex
CREATE INDEX "payments_parent_payment_id_idx" ON "payments"("parent_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_property_id_receipt_number_key" ON "payments"("property_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_property_id_idempotency_key_key" ON "payments"("property_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "properties_id_organization_id_key" ON "properties"("id", "organization_id");

-- AddForeignKey
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_room_type_id_organization_id_property_id_fkey" FOREIGN KEY ("room_type_id", "organization_id", "property_id") REFERENCES "room_types"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_cleaning_logs" ADD CONSTRAINT "room_cleaning_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_cleaning_logs" ADD CONSTRAINT "room_cleaning_logs_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_cleaning_logs" ADD CONSTRAINT "room_cleaning_logs_room_id_organization_id_property_id_fkey" FOREIGN KEY ("room_id", "organization_id", "property_id") REFERENCES "rooms"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_cleaning_logs" ADD CONSTRAINT "room_cleaning_logs_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guests" ADD CONSTRAINT "guests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_guest_id_organization_id_fkey" FOREIGN KEY ("guest_id", "organization_id") REFERENCES "guests"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_room_id_organization_id_property_id_fkey" FOREIGN KEY ("room_id", "organization_id", "property_id") REFERENCES "rooms"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_room_type_id_organization_id_property_id_fkey" FOREIGN KEY ("room_type_id", "organization_id", "property_id") REFERENCES "room_types"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_checked_in_by_user_id_fkey" FOREIGN KEY ("checked_in_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_checked_out_by_user_id_fkey" FOREIGN KEY ("checked_out_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancelled_by_user_id_fkey" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_folios" ADD CONSTRAINT "room_folios_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_folios" ADD CONSTRAINT "room_folios_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_folios" ADD CONSTRAINT "room_folios_booking_id_organization_id_property_id_fkey" FOREIGN KEY ("booking_id", "organization_id", "property_id") REFERENCES "bookings"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_folios" ADD CONSTRAINT "room_folios_guest_id_organization_id_fkey" FOREIGN KEY ("guest_id", "organization_id") REFERENCES "guests"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_folios" ADD CONSTRAINT "room_folios_checkout_override_by_user_id_fkey" FOREIGN KEY ("checkout_override_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_folio_id_organization_id_property_id_fkey" FOREIGN KEY ("folio_id", "organization_id", "property_id") REFERENCES "room_folios"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_posted_by_user_id_fkey" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_voided_by_user_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_line_items" ADD CONSTRAINT "folio_line_items_reversal_of_item_id_fkey" FOREIGN KEY ("reversal_of_item_id") REFERENCES "folio_line_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_property_id_organization_id_fkey" FOREIGN KEY ("property_id", "organization_id") REFERENCES "properties"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_folio_id_organization_id_property_id_fkey" FOREIGN KEY ("folio_id", "organization_id", "property_id") REFERENCES "room_folios"("id", "organization_id", "property_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_received_by_user_id_fkey" FOREIGN KEY ("received_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_voided_by_user_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_parent_payment_id_fkey" FOREIGN KEY ("parent_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Enforce case-insensitive guest email uniqueness per organization when email is provided
CREATE UNIQUE INDEX "guests_org_email_unique_idx"
  ON "guests"("organization_id", LOWER("email"))
  WHERE "email" IS NOT NULL;

-- Enforce duplicate-charge protection for active ROOM_NIGHT and ROOM_QR_FOOD postings
-- Voided line items (is_voided = true) are excluded so corrected charges can be re-posted
CREATE UNIQUE INDEX "folio_line_items_dedup_idx"
  ON "folio_line_items"("folio_id", "source_type", "source_reference_id")
  WHERE "source_reference_id" IS NOT NULL AND "is_voided" = false;

-- Enforce stay boundary validity and financial integrity constraints
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_dates_valid" CHECK ("check_out_date" > "check_in_date");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_refund_parent_check" CHECK (
    ("transaction_type" = 'PAYMENT' AND "parent_payment_id" IS NULL) OR
    ("transaction_type" = 'REFUND' AND "parent_payment_id" IS NOT NULL)
  );
