-- Käivita teris_platform rolliga (BYPASSRLS), pärast prisma db push:
--   set -a && . ./.env && set +a && psql "${PLATFORM_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/soil-samples/01-geometry-backfill.sql
-- Mullaproovide punktid lat/lng → geometry (GeoJSON Point [lng, lat]). Kordkäivitatav.
UPDATE soil_samples
SET geometry = jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(lng, lat))
WHERE geometry IS NULL AND lat IS NOT NULL AND lng IS NOT NULL;
