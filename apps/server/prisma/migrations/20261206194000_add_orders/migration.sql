CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'REFUNDED');

CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PAID', 'EXPIRED', 'REFUNDED');

CREATE TYPE "PaymentAttemptStatus" AS ENUM ('SUCCEEDED', 'FAILED');

CREATE TYPE "InventoryReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED', 'REFUNDED');

CREATE TYPE "NotificationJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "deliveryCountry" "DeliveryCountry" NOT NULL,
    "currency" "Currency" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "couponId" TEXT,
    "couponCode" TEXT,
    "couponDiscountPercentage" DECIMAL(5,2),
    "couponCategory" "Category",
    "subtotalMinor" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL DEFAULT 0,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "expiredAt" TIMESTAMPTZ(3),
    "refundedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "category" "Category",
    "unitPriceMinor" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL DEFAULT 0,
    "vatRateBasisPoints" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InventoryReservation" (
    "orderItemId" TEXT NOT NULL,
    "stockedQuantity" INTEGER NOT NULL,
    "backorderedQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" "InventoryReservationStatus" NOT NULL DEFAULT 'RESERVED',

    CONSTRAINT "InventoryReservation_pkey" PRIMARY KEY ("orderItemId")
);

CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NotificationJob" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationJobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "leaseToken" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "NotificationJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Order_customerId_createdAt_id_idx" ON "Order"("customerId", "createdAt" DESC, "id");

CREATE INDEX "Order_status_expiresAt_idx" ON "Order"("status", "expiresAt");

CREATE UNIQUE INDEX "Order_customerId_idempotencyKey_key" ON "Order"("customerId", "idempotencyKey");

CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");

CREATE UNIQUE INDEX "OrderItem_orderId_productId_key" ON "OrderItem"("orderId", "productId");

CREATE INDEX "InventoryReservation_status_idx" ON "InventoryReservation"("status");

CREATE INDEX "PaymentAttempt_orderId_createdAt_idx" ON "PaymentAttempt"("orderId", "createdAt");

CREATE UNIQUE INDEX "PaymentAttempt_orderId_idempotencyKey_key" ON "PaymentAttempt"("orderId", "idempotencyKey");

CREATE UNIQUE INDEX "Refund_orderId_key" ON "Refund"("orderId");

CREATE UNIQUE INDEX "NotificationJob_orderId_key" ON "NotificationJob"("orderId");

CREATE UNIQUE INDEX "NotificationJob_eventKey_key" ON "NotificationJob"("eventKey");

CREATE INDEX "NotificationJob_status_nextAttemptAt_idx" ON "NotificationJob"("status", "nextAttemptAt");

CREATE INDEX "NotificationJob_status_leaseUntil_idx" ON "NotificationJob"("status", "leaseUntil");

CREATE UNIQUE INDEX "DiscountCoupon_id_customerId_key" ON "DiscountCoupon"("id", "customerId");

ALTER TABLE "Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Order" ADD CONSTRAINT "Order_couponId_customerId_fkey" FOREIGN KEY ("couponId", "customerId") REFERENCES "DiscountCoupon"("id", "customerId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "NotificationJob" ADD CONSTRAINT "NotificationJob_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Order_couponId_active_key" ON "Order" ("couponId")
    WHERE "couponId" IS NOT NULL AND "status" <> 'EXPIRED';

CREATE UNIQUE INDEX "PaymentAttempt_orderId_succeeded_key" ON "PaymentAttempt" ("orderId")
    WHERE "status" = 'SUCCEEDED';

ALTER TABLE "Order"
    ADD CONSTRAINT "Order_idempotencyKey_nonempty" CHECK (length(btrim("idempotencyKey")) > 0),
    ADD CONSTRAINT "Order_customerEmail_normalized" CHECK ("customerEmail" = lower(btrim("customerEmail")) AND length("customerEmail") > 0),
    ADD CONSTRAINT "Order_amounts_valid" CHECK (
        "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "discountMinor" <= "subtotalMinor"
        AND "taxMinor" >= 0 AND "totalMinor" >= 0
        AND "totalMinor"::bigint = "subtotalMinor"::bigint - "discountMinor"::bigint + "taxMinor"::bigint
    ),
    ADD CONSTRAINT "Order_expiration_deadline" CHECK ("expiresAt" = "createdAt" + INTERVAL '10 minutes'),
    ADD CONSTRAINT "Order_coupon_snapshot_valid" CHECK (
        ("couponId" IS NULL AND "couponCode" IS NULL AND "couponDiscountPercentage" IS NULL AND "couponCategory" IS NULL)
        OR ("couponId" IS NOT NULL AND "couponCode" IS NOT NULL AND length(btrim("couponCode")) > 0
            AND "couponDiscountPercentage" IS NOT NULL AND "couponDiscountPercentage" BETWEEN 0 AND 100)
    ),
    ADD CONSTRAINT "Order_lifecycle_valid" CHECK (
        ("status" = 'PENDING_PAYMENT' AND "paymentStatus" = 'UNPAID' AND "paidAt" IS NULL AND "expiredAt" IS NULL AND "refundedAt" IS NULL)
        OR ("status" = 'CONFIRMED' AND "paymentStatus" = 'PAID' AND "paidAt" IS NOT NULL AND "expiredAt" IS NULL AND "refundedAt" IS NULL)
        OR ("status" = 'EXPIRED' AND "paymentStatus" = 'EXPIRED' AND "paidAt" IS NULL AND "expiredAt" IS NOT NULL AND "refundedAt" IS NULL)
        OR ("status" = 'REFUNDED' AND "paymentStatus" = 'REFUNDED' AND "paidAt" IS NOT NULL AND "refundedAt" IS NOT NULL AND "expiredAt" IS NULL)
    ),
    ADD CONSTRAINT "Order_timestamps_valid" CHECK (
        ("paidAt" IS NULL OR ("paidAt" >= "createdAt" AND "paidAt" < "expiresAt"))
        AND ("expiredAt" IS NULL OR "expiredAt" >= "expiresAt")
        AND ("refundedAt" IS NULL OR "refundedAt" >= "paidAt")
    );

ALTER TABLE "OrderItem"
    ADD CONSTRAINT "OrderItem_quantity_positive" CHECK ("quantity" > 0),
    ADD CONSTRAINT "OrderItem_amounts_valid" CHECK (
        "unitPriceMinor" >= 0 AND "subtotalMinor" >= 0 AND "discountMinor" >= 0
        AND "discountMinor" <= "subtotalMinor" AND "taxMinor" >= 0 AND "totalMinor" >= 0
        AND "subtotalMinor"::bigint = "unitPriceMinor"::bigint * "quantity"::bigint
        AND "totalMinor"::bigint = "subtotalMinor"::bigint - "discountMinor"::bigint + "taxMinor"::bigint
    ),
    ADD CONSTRAINT "OrderItem_vatRateBasisPoints_range" CHECK ("vatRateBasisPoints" BETWEEN 0 AND 10000);

ALTER TABLE "InventoryReservation"
    ADD CONSTRAINT "InventoryReservation_quantities_valid" CHECK (
        "stockedQuantity" >= 0 AND "backorderedQuantity" >= 0
        AND "stockedQuantity"::bigint + "backorderedQuantity"::bigint > 0
    );

ALTER TABLE "PaymentAttempt"
    ADD CONSTRAINT "PaymentAttempt_amountMinor_nonnegative" CHECK ("amountMinor" >= 0),
    ADD CONSTRAINT "PaymentAttempt_idempotencyKey_nonempty" CHECK (length(btrim("idempotencyKey")) > 0);

ALTER TABLE "Refund"
    ADD CONSTRAINT "Refund_amountMinor_nonnegative" CHECK ("amountMinor" >= 0),
    ADD CONSTRAINT "Refund_idempotencyKey_nonempty" CHECK (length(btrim("idempotencyKey")) > 0);

ALTER TABLE "NotificationJob"
    ADD CONSTRAINT "NotificationJob_eventKey_nonempty" CHECK (length(btrim("eventKey")) > 0),
    ADD CONSTRAINT "NotificationJob_payload_object" CHECK (jsonb_typeof("payload") = 'object'),
    ADD CONSTRAINT "NotificationJob_attempts_valid" CHECK ("maxAttempts" > 0 AND "attempts" >= 0 AND "attempts" <= "maxAttempts"),
    ADD CONSTRAINT "NotificationJob_lease_valid" CHECK (
        ("status" = 'PROCESSING' AND "leaseUntil" IS NOT NULL AND "leaseToken" IS NOT NULL AND length(btrim("leaseToken")) > 0)
        OR ("status" <> 'PROCESSING' AND "leaseUntil" IS NULL AND "leaseToken" IS NULL)
    ),
    ADD CONSTRAINT "NotificationJob_completion_valid" CHECK (
        ("status" = 'COMPLETED' AND "completedAt" IS NOT NULL AND "completedAt" >= "createdAt")
        OR ("status" <> 'COMPLETED' AND "completedAt" IS NULL)
    );
