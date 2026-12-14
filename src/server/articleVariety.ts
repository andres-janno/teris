// src/server/articleVariety.ts — seemneartikli sort PRIA Eesti sordiregistrist: artikkel seotakse kultuuride registri sordiga.
// Sordi otsing: sama registrikirjega sort → sama nimega sidumata sort valitud kultuuris (seotakse) → uus sort valitud kultuuri alla.
import { randomUUID } from 'node:crypto';
import { prisma, type TxClient } from './db.ts';
import { nameKey } from '../services/pria.ts';

export type SeedVarietyPlan =
  | { kind: 'keep' } // sisendis polnud sordi valikut (nt AI ühendus): cropVarietyId tuleb tavalisest väljast
  | { kind: 'clear' }
  | { kind: 'use'; cropVarietyId: string }
  | { kind: 'link'; cropVarietyId: string; priaVarietyId: string }
  | { kind: 'create'; cropId: string; name: string; priaVarietyId: string };

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Kontroll enne salvestamist (veatekst → 400). b.priaVarietyId = PriaVariety.id või null, b.varietyCropId = uue sordi kultuur. */
export async function planSeedVariety(b: any, isSeed: boolean): Promise<SeedVarietyPlan | string> {
  if (!b || !('priaVarietyId' in b)) return { kind: 'keep' };
  const regId = str(b.priaVarietyId, 64);
  if (!isSeed || !regId) return { kind: 'clear' };
  const reg = await prisma.priaVariety.findUnique({ where: { id: regId }, select: { id: true, name: true } });
  if (!reg) return 'Sordiregistri kirjet ei leitud';
  const cropId = str(b.varietyCropId, 64);
  const linked = await prisma.cropVariety.findMany({ where: { priaVarietyId: reg.id }, select: { id: true, cropId: true } });
  if (linked.length) return { kind: 'use', cropVarietyId: (linked.find((v) => v.cropId === cropId) ?? linked[0]).id };
  if (!cropId) return `Vali kultuur, mille alla sort „${reg.name}“ kultuuride registrisse lisatakse`;
  const crop = await prisma.crop.findUnique({ where: { id: cropId }, select: { id: true, varieties: { where: { priaVarietyId: null }, select: { id: true, name: true } } } });
  if (!crop) return 'Kultuuri ei leitud';
  const same = crop.varieties.find((v) => nameKey(v.name) === nameKey(reg.name));
  return same ? { kind: 'link', cropVarietyId: same.id, priaVarietyId: reg.id } : { kind: 'create', cropId: crop.id, name: reg.name, priaVarietyId: reg.id };
}

/** Tehingus: undefined = cropVarietyId jääb sisendi järgi; muidu artikli uus cropVarietyId. */
export async function applySeedVariety(tx: TxClient, plan: SeedVarietyPlan): Promise<string | null | undefined> {
  switch (plan.kind) {
    case 'keep': return undefined;
    case 'clear': return null;
    case 'use': return plan.cropVarietyId;
    case 'link':
      await tx.cropVariety.update({ where: { id: plan.cropVarietyId }, data: { priaVarietyId: plan.priaVarietyId } });
      return plan.cropVarietyId;
    case 'create':
      return (await tx.cropVariety.create({ data: { id: `variety-${randomUUID()}`, cropId: plan.cropId, name: plan.name, priaVarietyId: plan.priaVarietyId } })).id;
  }
}
