-- Käivita omanikuna: set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/pria/01-entry-delete-trigger.sql
-- Korduvkäivitatav. Kande kustutamisel (ka kaskaadiga töölt/hooajalt): PRIA-s olla võivad osad → PENDING_DELETE,
-- PRIA-le teadmata osad kustutatakse. Seejärel paneb FK (SetNull) work_entry_id = NULL.
CREATE OR REPLACE FUNCTION pria_sync_on_entry_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE pria_activity_syncs SET status = 'PENDING_DELETE', "updatedAt" = now()
   WHERE work_entry_id = OLD.id AND status <> 'DELETED' AND (sent_hash IS NOT NULL OR status = 'SENDING');
  DELETE FROM pria_activity_syncs
   WHERE work_entry_id = OLD.id AND (status = 'DELETED' OR (sent_hash IS NULL AND status <> 'SENDING' AND status <> 'PENDING_DELETE'));
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS pria_sync_on_entry_delete ON work_entries;
CREATE TRIGGER pria_sync_on_entry_delete BEFORE DELETE ON work_entries FOR EACH ROW EXECUTE FUNCTION pria_sync_on_entry_delete();
