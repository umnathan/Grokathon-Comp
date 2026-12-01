-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PatientStatus" AS ENUM ('checked_in', 'triaging', 'waiting', 'called', 'in_progress', 'completed', 'escalated', 'left');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('available', 'occupied', 'cleaning', 'down');

-- CreateEnum
CREATE TYPE "ProviderStatus" AS ENUM ('available', 'with_patient', 'late', 'off');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "TaskType" AS ENUM ('publish_avs', 'book_followup', 'reassign_provider', 'cancel_visit', 'reschedule_followup', 'escalate_beyond_notify', 'send_care_message');

-- CreateEnum
CREATE TYPE "Actor" AS ENUM ('patient', 'staff', 'grok_comp_bot_1', 'grok_comp_bot_2', 'system');

-- CreateEnum
CREATE TYPE "EsiSource" AS ENUM ('bot', 'staff', 'fallback');

-- CreateEnum
CREATE TYPE "LeftReason" AS ENUM ('walked_out', 'no_show', 'cancelled', 'other');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('draft', 'pending_approval', 'sent', 'failed');

-- CreateEnum
CREATE TYPE "MsgDirection" AS ENUM ('outbound', 'inbound');

-- CreateEnum
CREATE TYPE "MsgChannel" AS ENUM ('in_app');

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "age" INTEGER,
    "symptoms" TEXT NOT NULL,
    "bodyArea" TEXT,
    "bodyView" TEXT,
    "checkInCode" TEXT NOT NULL,
    "status" "PatientStatus" NOT NULL DEFAULT 'checked_in',
    "esiLevel" INTEGER,
    "esiLevelOriginal" INTEGER,
    "esiSource" "EsiSource",
    "esiLabel" TEXT,
    "isDiagnosis" BOOLEAN NOT NULL DEFAULT false,
    "redFlags" JSONB NOT NULL,
    "escalate" BOOLEAN NOT NULL DEFAULT false,
    "escalateAcknowledgedAt" TIMESTAMP(3),
    "escalateAcknowledgedBy" TEXT,
    "triageReason" TEXT,
    "recommendedRole" TEXT,
    "waitEstimateMin" INTEGER,
    "statusPageText" TEXT,
    "leftReason" "LeftReason",
    "roomId" TEXT,
    "providerId" TEXT,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RedFlagAcknowledgement" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "flag" TEXT NOT NULL,
    "acknowledgedBy" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RedFlagAcknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'available',
    "downReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Provider" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" "ProviderStatus" NOT NULL DEFAULT 'available',
    "lateMinutes" INTEGER,
    "expectedBackAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "avsDraft" TEXT,
    "avsFinal" TEXT,
    "avsApprovedAt" TIMESTAMP(3),
    "avsApprovedBy" TEXT,
    "dischargeInstructions" TEXT,
    "followUpSuggestedAt" TIMESTAMP(3),
    "followUpBookedAt" TIMESTAMP(3),
    "gettingWorse" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "type" "TaskType" NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'pending',
    "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
    "title" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "recommendedAction" TEXT NOT NULL,
    "expectedBenefit" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "patientId" TEXT,
    "createdBy" "Actor" NOT NULL,
    "decidedBy" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor" "Actor" NOT NULL,
    "patientId" TEXT,
    "roomId" TEXT,
    "providerId" TEXT,
    "taskId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "direction" "MsgDirection" NOT NULL,
    "channel" "MsgChannel" NOT NULL,
    "body" TEXT NOT NULL,
    "changesCare" BOOLEAN NOT NULL DEFAULT false,
    "taskId" TEXT,
    "status" "MessageStatus" NOT NULL DEFAULT 'draft',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "key" TEXT NOT NULL,
    "responseStatus" INTEGER NOT NULL,
    "responseBody" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Patient_checkInCode_key" ON "Patient"("checkInCode");

-- CreateIndex
CREATE UNIQUE INDEX "RedFlagAcknowledgement_patientId_flag_key" ON "RedFlagAcknowledgement"("patientId", "flag");

-- CreateIndex
CREATE UNIQUE INDEX "Room_name_key" ON "Room"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_patientId_key" ON "Visit"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "Event_idempotencyKey_key" ON "Event"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RedFlagAcknowledgement" ADD CONSTRAINT "RedFlagAcknowledgement_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

