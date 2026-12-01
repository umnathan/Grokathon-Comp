ALTER TABLE "Patient" ADD COLUMN "careFocus" TEXT;
ALTER TABLE "Provider" ADD COLUMN "careFocuses" TEXT[] NOT NULL DEFAULT ARRAY['general']::TEXT[];

UPDATE "Provider" SET "careFocuses" = ARRAY['general','pediatric']
WHERE "id" IN ('prov_syn_lee', 'prov_syn_east');
UPDATE "Provider" SET "careFocuses" = ARRAY['general','injury']
WHERE "id" IN ('prov_syn_patel', 'prov_syn_west');

INSERT INTO "Provider" ("id", "locationId", "name", "role", "careFocuses", "updatedAt") VALUES
  ('prov_syn_east_injury', 'east', 'Dr. Rivera (synthetic)', 'physician', ARRAY['general','injury'], CURRENT_TIMESTAMP),
  ('prov_syn_west_pediatric', 'west', 'Dr. Singh (synthetic)', 'physician', ARRAY['general','pediatric'], CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
