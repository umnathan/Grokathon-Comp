-- Who wrote a message: patient, staff, grok (automated), or null for older rows.
ALTER TABLE "Message" ADD COLUMN "sender" TEXT;
