-- scripts/pria/02-classifier-codes.sql — PRIA valikud nimest PRIA klassifikaatori koodiks (2026-12-10).
-- Teris salvestab materjali liigi, seire liigi, saagi ja kultuuri tüübi, väetamisviisi ja labori PRIA koodina
-- (src/server/pria/normalize.ts). See skript teisendab varem salvestatud nimed. Korduvkäivitatav (kood jääb koodiks).
-- Käivitus (RLS: platvormi ühendus): set -a && . ./.env && set +a && psql "${PLATFORM_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/pria/02-classifier-codes.sql
begin;

create temp table cls on commit drop as
  select "group" g, code, lower(regexp_replace(name, '[^[:alnum:]]', '', 'g')) k from pria_classifiers;

-- Nimi või kood → kood grupi järjekorra eelistusega; tundmatu jääb muutmata
create function pg_temp.pria_code(v text, groups text[]) returns text language sql stable as $$
  select coalesce((
    select c.code from cls c
    where c.g = any(groups) and (c.code = v or c.k = lower(regexp_replace(v, '[^[:alnum:]]', '', 'g')))
    order by (c.code = v) desc, array_position(groups, c.g), c.code limit 1), v)
$$;

-- 1. Terise varasemad nimed, mis PRIA nimekirjas on teisiti, ja impordi kodeeringuvead
update articles set "priaRegister" = 'VAETIS_REGISTRIST' where "priaRegister" = 'Väetis registrist';
update articles set "priaRegister" = 'VAETIS_EL' where "priaRegister" = 'EL väetisetooted ja muud'; -- kõik kasutusel väetamisel
update articles set "priaRegister" = 'VEDELSONNIK' where "priaRegister" = 'Vedelsõnnik sh töödeldult';
update articles set "priaRegister" = 'SORT_EL' where "priaRegister" like 'EL %htne sordileht';

update field_work_lines l set "priaRegister" = case
    when l."priaRegister" = 'Väetis registrist' then 'VAETIS_REGISTRIST'
    when l."priaRegister" = 'Vedelsõnnik sh töödeldult' then 'VEDELSONNIK'
    when l."priaRegister" like 'EL %htne sordileht' then 'SORT_EL'
    when l."priaRegister" = 'EL väetisetooted ja muud' then
      case when (select wt."priaCode" from field_works fw join work_types wt on wt.id = fw."workTypeId" where fw.id = l."fieldWorkId") = 'Lupjamine' then 'LUBIAINE' else 'VAETIS_EL' end
  end
  where l.kind = 'MATERIAL' and (l."priaRegister" in ('Väetis registrist', 'Vedelsõnnik sh töödeldult', 'EL väetisetooted ja muud') or l."priaRegister" like 'EL %htne sordileht');

update work_entry_lines l set "priaRegister" = case
    when l."priaRegister" = 'Väetis registrist' then 'VAETIS_REGISTRIST'
    when l."priaRegister" = 'Vedelsõnnik sh töödeldult' then 'VEDELSONNIK'
    when l."priaRegister" like 'EL %htne sordileht' then 'SORT_EL'
    when l."priaRegister" = 'EL väetisetooted ja muud' then
      case when (select wt."priaCode" from work_entries e join field_works fw on fw.id = e."fieldWorkId" join work_types wt on wt.id = fw."workTypeId" where e.id = l."entryId") = 'Lupjamine' then 'LUBIAINE' else 'VAETIS_EL' end
  end
  where l.kind = 'MATERIAL' and (l."priaRegister" in ('Väetis registrist', 'Vedelsõnnik sh töödeldult', 'EL väetisetooted ja muud') or l."priaRegister" like 'EL %htne sordileht');

update field_work_lines set "priaSpec" = 'POHIKULTUUR' where kind = 'HARVEST' and "priaSpec" like 'P%hikultuur';
update work_entry_lines set "priaSpec" = 'POHIKULTUUR' where kind = 'HARVEST' and "priaSpec" like 'P%hikultuur';
update field_work_lines set "priaSpec" = 'ALLAKULV' where kind = 'HARVEST' and "priaSpec" = 'Allakülv';
update work_entry_lines set "priaSpec" = 'ALLAKULV' where kind = 'HARVEST' and "priaSpec" = 'Allakülv';
update field_work_lines set "priaKind" = 'POHK' where kind = 'HARVEST' and "priaKind" = 'Põhk';
update work_entry_lines set "priaKind" = 'POHK' where kind = 'HARVEST' and "priaKind" = 'Põhk';

-- 2. PRIA nimed → koodid
update articles set "priaRegister" = pg_temp.pria_code("priaRegister", array['SORDIREGISTER', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL'])
  where "priaRegister" is not null;
update articles set "priaSpec" = pg_temp.pria_code("priaSpec", array['SERTIFIKAAT']) where "priaSpec" is not null;

update field_work_lines set "priaRegister" = pg_temp.pria_code("priaRegister", array['SORDIREGISTER', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL'])
  where kind = 'MATERIAL' and "priaRegister" is not null;
update work_entry_lines set "priaRegister" = pg_temp.pria_code("priaRegister", array['SORDIREGISTER', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL'])
  where kind = 'MATERIAL' and "priaRegister" is not null;
update work_entry_lines set "priaSpec" = pg_temp.pria_code("priaSpec", array['SERTIFIKAAT']) where kind = 'MATERIAL' and "priaSpec" is not null;
update field_work_lines set "priaSpec" = pg_temp.pria_code("priaSpec", array['SERTIFIKAAT']) where kind = 'MATERIAL' and "priaSpec" is not null;

update work_entry_lines set "priaRegister" = pg_temp.pria_code("priaRegister", array['SEIRE_LIIK']) where kind = 'OBSERVATION' and "priaRegister" is not null;
update field_work_lines set "priaRegister" = pg_temp.pria_code("priaRegister", array['SEIRE_LIIK']) where kind = 'OBSERVATION' and "priaRegister" is not null;

update work_entry_lines set "priaKind" = pg_temp.pria_code("priaKind", array['SAAGI_TYYP']), "priaSpec" = pg_temp.pria_code("priaSpec", array['KULTUURI_TYYP'])
  where kind = 'HARVEST' and ("priaKind" is not null or "priaSpec" is not null);
update field_work_lines set "priaKind" = pg_temp.pria_code("priaKind", array['SAAGI_TYYP']), "priaSpec" = pg_temp.pria_code("priaSpec", array['KULTUURI_TYYP'])
  where kind = 'HARVEST' and ("priaKind" is not null or "priaSpec" is not null);

update field_works set method = pg_temp.pria_code(method, array['VAETAMISVIIS', 'LABOR']) where method is not null;
update work_entries set method = pg_temp.pria_code(method, array['VAETAMISVIIS', 'LABOR']) where method is not null;

-- 3. Kontroll: koodiks teisendamata väärtused (materjali priaSpec võib olla vaba tekst)
\pset format unaligned
\pset fieldsep ' | '
select 'articles.priaRegister' f, "priaRegister" v, count(*) from articles where "priaRegister" is not null and "priaRegister" not in (select code from cls) group by 2
union all select 'fwl.' || kind || '.priaRegister', "priaRegister", count(*) from field_work_lines where "priaRegister" is not null and "priaRegister" not in (select code from cls) group by kind, 2
union all select 'wel.' || kind || '.priaRegister', "priaRegister", count(*) from work_entry_lines where "priaRegister" is not null and "priaRegister" not in (select code from cls) group by kind, 2
union all select 'wel.HARVEST.priaKind', "priaKind", count(*) from work_entry_lines where kind = 'HARVEST' and "priaKind" is not null and "priaKind" not in (select code from cls) group by 2
union all select 'wel.HARVEST.priaSpec', "priaSpec", count(*) from work_entry_lines where kind = 'HARVEST' and "priaSpec" is not null and "priaSpec" not in (select code from cls) group by 2
union all select 'fwl.HARVEST.priaKind', "priaKind", count(*) from field_work_lines where kind = 'HARVEST' and "priaKind" is not null and "priaKind" not in (select code from cls) group by 2
union all select 'fwl.HARVEST.priaSpec', "priaSpec", count(*) from field_work_lines where kind = 'HARVEST' and "priaSpec" is not null and "priaSpec" not in (select code from cls) group by 2
union all select 'field_works.method', method, count(*) from field_works where method is not null and method not in (select code from cls) group by 2
union all select 'work_entries.method', method, count(*) from work_entries where method is not null and method not in (select code from cls) group by 2
order by 1, 2;

commit;
