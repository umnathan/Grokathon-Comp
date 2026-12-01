ALTER TABLE "Patient" ADD COLUMN "locationId" TEXT NOT NULL DEFAULT 'central';

CREATE INDEX "Patient_locationId_status_idx" ON "Patient"("locationId", "status");
