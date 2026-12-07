CREATE TABLE "SimulatedEmail" (
    "eventKey" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SimulatedEmail_pkey" PRIMARY KEY ("eventKey")
);

ALTER TABLE "SimulatedEmail" ADD CONSTRAINT "SimulatedEmail_eventKey_fkey" FOREIGN KEY ("eventKey") REFERENCES "NotificationJob"("eventKey") ON DELETE CASCADE ON UPDATE CASCADE;
