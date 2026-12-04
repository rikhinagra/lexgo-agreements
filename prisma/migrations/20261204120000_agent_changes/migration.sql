-- Who recorded a change in the number of assistants.
ALTER TABLE "AgentChange" ADD COLUMN "createdBy" TEXT;

-- The extra invoice that an increase in assistants makes. One invoice per change.
ALTER TABLE "Invoice" ADD COLUMN "changeId" TEXT;
CREATE UNIQUE INDEX "Invoice_changeId_key" ON "Invoice"("changeId");
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "AgentChange"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A month can now have several extra (ADJUSTMENT) invoices, but still only one regular invoice.
DROP INDEX "Invoice_mouId_serviceYear_serviceMonth_kind_key";
CREATE UNIQUE INDEX "Invoice_one_regular_per_month" ON "Invoice"("mouId", "serviceYear", "serviceMonth", "kind") WHERE "kind" <> 'ADJUSTMENT';
