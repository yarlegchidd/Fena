CREATE TYPE "DeliveryCountry" AS ENUM ('GB', 'IE');

CREATE TYPE "Currency" AS ENUM ('GBP', 'EUR');

CREATE TYPE "Category" AS ENUM ('furniture', 'electronics');

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "deliveryCountry" "DeliveryCountry" NOT NULL,
    "orderCurrency" "Currency" NOT NULL,
    "completedOrdersCount" INTEGER NOT NULL DEFAULT 0,
    "abandonedOrdersCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DiscountCoupon" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expired" BOOLEAN NOT NULL DEFAULT false,
    "discountPercentage" DECIMAL(5,2) NOT NULL,
    "category" "Category",

    CONSTRAINT "DiscountCoupon_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "inStock" INTEGER NOT NULL DEFAULT 0,
    "allowSellingWhenOutOfStock" BOOLEAN NOT NULL DEFAULT false,
    "category" "Category",
    "gbpMinor" INTEGER,
    "eurMinor" INTEGER,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Customer_email_key" ON "Customer"("email");

CREATE UNIQUE INDEX "DiscountCoupon_customerId_code_key" ON "DiscountCoupon"("customerId", "code");

ALTER TABLE "DiscountCoupon" ADD CONSTRAINT "DiscountCoupon_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Customer"
    ADD CONSTRAINT "Customer_email_normalized" CHECK ("email" = lower(btrim("email")) AND length("email") > 0),
    ADD CONSTRAINT "Customer_completedOrdersCount_nonnegative" CHECK ("completedOrdersCount" >= 0),
    ADD CONSTRAINT "Customer_abandonedOrdersCount_nonnegative" CHECK ("abandonedOrdersCount" >= 0);

ALTER TABLE "DiscountCoupon"
    ADD CONSTRAINT "DiscountCoupon_discountPercentage_range" CHECK ("discountPercentage" >= 0 AND "discountPercentage" <= 100),
    ADD CONSTRAINT "DiscountCoupon_code_nonempty" CHECK (length(btrim("code")) > 0);

ALTER TABLE "Product"
    ADD CONSTRAINT "Product_inStock_nonnegative" CHECK ("inStock" >= 0),
    ADD CONSTRAINT "Product_gbpMinor_nonnegative" CHECK ("gbpMinor" >= 0),
    ADD CONSTRAINT "Product_eurMinor_nonnegative" CHECK ("eurMinor" >= 0);
