// src/server/pria/registryMatch.ts — artiklite (taimekaitsevahendid, väetised) ja sortide nimevasted PRIA registritega.
// Pakkumine; inimene kinnitab. EXACT = sama nimi; LIKELY = artikli nimi algab registri nimega (nt pakendi suurus lõpus).
import { prisma } from '../db.ts';
import { nameKey } from '../../services/pria.ts';
import { loadClassifierIndex } from './classifiers.ts';

type Reg = { id: string; name: string; regNo: string };
export type RegistryMatch = { kind: 'PLANT_PROTECTION' | 'FERTILIZER' | 'VARIETY'; targetId: string; targetName: string; registryId: string; registryName: string; regNo: string; confidence: 'EXACT' | 'LIKELY' };

export function matchByName(name: string, reg: Reg[]): (Reg & { confidence: 'EXACT' | 'LIKELY' }) | null {
  const k = nameKey(name);
  const exact = reg.filter((r) => nameKey(r.name) === k);
  if (exact.length === 1) return { ...exact[0], confidence: 'EXACT' };
  const likely = reg.filter((r) => k.startsWith(`${nameKey(r.name)} `));
  return likely.length === 1 ? { ...likely[0], confidence: 'LIKELY' } : null;
}

export async function suggestRegistryMatches(): Promise<RegistryMatch[]> {
  const [articles, varieties, tkv, fert, sorts] = await Promise.all([
    prisma.article.findMany({ where: { isActive: true, priaOffRegister: false, priaPlantProtectionId: null, priaFertilizerId: null }, select: { id: true, name: true, priaRegister: true } }),
    prisma.cropVariety.findMany({ where: { isActive: true, priaVarietyId: null }, select: { id: true, name: true } }),
    prisma.priaPlantProtectionProduct.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, regNo: true } }),
    prisma.priaFertilizer.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, regNo: true } }),
    prisma.priaVariety.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, srid: true } })
  ]);
  const out: RegistryMatch[] = [];
  const cls = await loadClassifierIndex();
  // Materjali liigi (PRIA kood) grupp ütleb, kumba registrisse artikkel kuulub; liigita artiklit proovitakse mõlemast
  const kindOf = (reg: string | null): RegistryMatch['kind'] | null =>
    !reg ? null : cls.name('TKV_MATERJAL', reg) ? 'PLANT_PROTECTION' : cls.name('VAETAMISE_MATERJAL', reg) || cls.name('LUPJAMISE_MATERJAL', reg) ? 'FERTILIZER' : null;
  for (const a of articles) {
    const kind = kindOf(a.priaRegister);
    for (const [k, reg] of (kind ? [[kind, kind === 'PLANT_PROTECTION' ? tkv : fert]] : [['PLANT_PROTECTION', tkv], ['FERTILIZER', fert]]) as [RegistryMatch['kind'], Reg[]][]) {
      const m = matchByName(a.name, reg);
      if (m) { out.push({ kind: k, targetId: a.id, targetName: a.name, registryId: m.id, registryName: m.name, regNo: m.regNo, confidence: m.confidence }); break; }
    }
  }
  const sortReg = sorts.map((s) => ({ id: s.id, name: s.name, regNo: String(s.srid) }));
  for (const v of varieties) {
    const m = matchByName(v.name, sortReg);
    if (m) out.push({ kind: 'VARIETY', targetId: v.id, targetName: v.name, registryId: m.id, registryName: m.name, regNo: m.regNo, confidence: m.confidence });
  }
  return out.sort((a, b) => (a.confidence === b.confidence ? a.targetName.localeCompare(b.targetName, 'et') : a.confidence === 'EXACT' ? -1 : 1));
}
