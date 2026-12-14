-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_sourceLeadId_fkey" FOREIGN KEY ("sourceLeadId") REFERENCES "Lead"("leadId") ON DELETE SET NULL ON UPDATE CASCADE;
