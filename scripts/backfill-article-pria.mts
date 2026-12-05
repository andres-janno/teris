// scripts/backfill-article-pria.mts — artikli PRIA register kanderidade põhjal (üks kord, live). Kasutus (serveris):
//   npx tsx scripts/backfill-article-pria.mts                   # kuiv jooks: täidetavad + vastuolud
//   npx tsx scripts/backfill-article-pria.mts --apply           # täidab ainult tühjad, ühe väärtusega
//   npx tsx scripts/backfill-article-pria.mts --apply --set "Stabilan 750 SL=Kasvuinhibiitor"
// Kasutab PLATFORM_DATABASE_URL-i (RLS-ist mööda, kõik ettevõtted).
// Ühendus käib Prisma kaudu (projektis pole pg-draiverit), sama mis scripts/auth-smoke.mts.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const sets = new Map<string, string>();
args.forEach((a, i) => { if (a === '--set' && args[i + 1]) { const [n, v] = args[i + 1].split('='); sets.set(n.trim(), v.trim()); } });

const url = process.env.PLATFORM_DATABASE_URL;
if (!url) throw new Error('PLATFORM_DATABASE_URL puudub');
const db = new PrismaClient({ datasources: { db: { url } } });

type Row = { id: string; tenant_id: string; name: string; reg: string | null; line_regs: string[] };
const rows = await db.$queryRawUnsafe<Row[]>(`
  select a.id, a.tenant_id, a.name, a."priaRegister" as reg, array_agg(distinct l."priaRegister") as line_regs
  from articles a join work_entry_lines l on l."articleId" = a.id
  where l.kind = 'MATERIAL' and l."priaRegister" is not null
  group by a.id, a.tenant_id, a.name, a."priaRegister"`);

const fill: Row[] = [], conflicts: Row[] = [];
for (const r of rows) {
  const others = r.line_regs.filter((v) => v !== r.reg);
  if (!r.reg && r.line_regs.length === 1) fill.push(r);
  else if (others.length > 0) conflicts.push(r);
}
console.log('Täidetakse (artiklil tühi, ridadel üks väärtus):');
for (const r of fill) console.log(`  ${r.name}  →  ${r.line_regs[0]}`);
console.log('\nVastuolud (vali --set "<nimi>=<register>"):');
for (const r of conflicts) console.log(`  ${r.name}: artiklil „${r.reg ?? '–'}“, ridadel ${r.line_regs.map((v) => `„${v}“`).join(', ')}`);

if (apply) {
  for (const r of fill) await db.$executeRawUnsafe(`update articles set "priaRegister" = $1, "updatedBy" = 'pria-korrastus' where id = $2 and "priaRegister" is null`, r.line_regs[0], r.id);
  for (const r of conflicts) {
    const v = sets.get(r.name);
    if (v) await db.$executeRawUnsafe(`update articles set "priaRegister" = $1, "updatedBy" = 'pria-korrastus' where id = $2`, v, r.id);
  }
  console.log(`\nKirjutatud: ${fill.length} täidetud, ${conflicts.filter((r) => sets.has(r.name)).length} vastuolu lahendatud.`);
} else console.log('\nKuiv jooks — midagi ei kirjutatud.');
await db.$disconnect();
