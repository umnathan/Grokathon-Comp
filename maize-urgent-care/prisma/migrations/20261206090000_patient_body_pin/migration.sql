-- Exact 3D pin a patient dropped on the body map at check-in (model + point + normal).
ALTER TABLE "Patient" ADD COLUMN "bodyPin" JSONB;
