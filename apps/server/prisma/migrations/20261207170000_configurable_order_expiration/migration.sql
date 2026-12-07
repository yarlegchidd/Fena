ALTER TABLE "Order"
    DROP CONSTRAINT "Order_expiration_deadline",
    ADD CONSTRAINT "Order_expiration_deadline" CHECK ("expiresAt" > "createdAt");
