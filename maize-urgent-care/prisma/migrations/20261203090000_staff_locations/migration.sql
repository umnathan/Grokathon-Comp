ALTER TABLE "Room" ADD COLUMN "locationId" TEXT NOT NULL DEFAULT 'central';
ALTER TABLE "Provider" ADD COLUMN "locationId" TEXT NOT NULL DEFAULT 'central';

DROP INDEX "Room_name_key";
CREATE UNIQUE INDEX "Room_locationId_name_key" ON "Room"("locationId", "name");
CREATE INDEX "Room_locationId_status_idx" ON "Room"("locationId", "status");
CREATE INDEX "Provider_locationId_status_idx" ON "Provider"("locationId", "status");

INSERT INTO "Room" ("id", "locationId", "name", "updatedAt") VALUES
  ('room_syn_east_1', 'east', 'Exam 1', CURRENT_TIMESTAMP),
  ('room_syn_east_2', 'east', 'Exam 2', CURRENT_TIMESTAMP),
  ('room_syn_west_1', 'west', 'Exam 1', CURRENT_TIMESTAMP),
  ('room_syn_west_2', 'west', 'Exam 2', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Provider" ("id", "locationId", "name", "role", "updatedAt") VALUES
  ('prov_syn_east', 'east', 'Dr. Morgan (synthetic)', 'physician', CURRENT_TIMESTAMP),
  ('prov_syn_west', 'west', 'Dr. Brooks (synthetic)', 'physician', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
