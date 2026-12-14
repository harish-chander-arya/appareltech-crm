/*
  Warnings:

  - A unique constraint covering the columns `[sourceLeadId]` on the table `FollowUp` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "sourceLeadId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "FollowUp_sourceLeadId_key" ON "FollowUp"("sourceLeadId");
