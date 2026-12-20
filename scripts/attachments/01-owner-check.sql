-- Manuse omaniku kontroll: täpselt üks viiteveerg on täidetud. Prisma db push ei halda CHECK-e ega kustuta neid.
-- Käivita omanikuna pärast db push-i: psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/attachments/01-owner-check.sql
-- Korduvkäivitatav. Uue omaniku veeru lisamisel lisa veerg ka siia.
ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_one_owner;
ALTER TABLE attachments ADD CONSTRAINT attachments_one_owner
  CHECK (num_nonnulls("soilSampleId", "workEntryId", "vehicleId", "implementId", "articleId", "stockDocumentId", "salesInvoiceId") = 1);
