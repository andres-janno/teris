// src/services/articlePria.ts — artikli PRIA vaste nimekirja jaoks. Samad reeglid mis PRIA saatmisel (server/pria/buildActivity.ts):
// registritoode vajab registrinumbrit, Eesti sordiregistri seeme seost sordiregistriga; muud PRIA liigid registrit ei vaja.
import type { Article } from '../types/fieldWork';

export type ArticlePriaState = 'linked' | 'inactive' | 'notNeeded' | 'missing';
export type ArticlePriaMatch = { state: ArticlePriaState; label: string; title: string };

export const ARTICLE_PRIA_STATE_LABEL: Record<ArticlePriaState, string> = {
  linked: 'Seotud', inactive: 'Registrist eemaldatud', notNeeded: 'Registrit ei vaja', missing: 'Vaste puudub'
};

// Registritoote liik tegevuse kaupa: liigita artiklit käsitletakse registritootena
const REGISTRY_KINDS = new Set(['TKV_REGISTRIST', 'VAETIS_REGISTRIST', 'LUBIVAETIS']);

type PriaArticle = Pick<Article, 'priaRegister' | 'priaOffRegister' | 'priaRegNo' | 'priaRegistryName' | 'priaRegistryActive' | 'priaVarietySrid'> & {
  category: Pick<Article['category'], 'systemKind'>;
};

/** null = artikli liik PRIA-sse ei lähe (teenus, kütus, toodang jms). */
export function articlePriaMatch(a: PriaArticle): ArticlePriaMatch | null {
  const kind = a.category.systemKind;
  if (kind === 'SEED') {
    if (a.priaVarietySrid) return { state: 'linked', label: `Sort ${a.priaVarietySrid}`, title: `Seotud Eesti sordiregistriga (sordi ID ${a.priaVarietySrid})` };
    if (!a.priaRegister) return { state: 'missing', label: 'Puudub', title: 'Sordiregister valimata ja sort pole seotud Eesti sordiregistriga' };
    if (a.priaRegister === 'SORT_EST') return { state: 'missing', label: 'Puudub', title: 'Eesti sordiregistri sort: seo sort sordiregistri kirjega' };
    return { state: 'notNeeded', label: 'Registrita', title: 'Sordiregister (EL või muu) ei vaja Eesti sordiregistri seost' };
  }
  if (kind !== 'FERTILIZER' && kind !== 'PLANT_PROTECTION') return null;
  if (a.priaRegNo) {
    const name = a.priaRegistryName ? `„${a.priaRegistryName}“ ` : '';
    return a.priaRegistryActive === false
      ? { state: 'inactive', label: `Reg nr ${a.priaRegNo}`, title: `PRIA registri kirje ${name}(nr ${a.priaRegNo}) on registrist eemaldatud` }
      : { state: 'linked', label: `Reg nr ${a.priaRegNo}`, title: `PRIA registri kirje ${name}(nr ${a.priaRegNo})` };
  }
  if (a.priaRegister && !REGISTRY_KINDS.has(a.priaRegister)) return { state: 'notNeeded', label: 'Registrita', title: 'Materjali PRIA liik ei vaja registrinumbrit' };
  if (a.priaOffRegister) {
    // Registriväline taimekaitsevahend läheb PRIA-sse muu vahendina; väetisel tuleb liik valida
    return kind === 'PLANT_PROTECTION'
      ? { state: 'notNeeded', label: 'Registriväline', title: 'Registriväline toode: PRIA-sse muu taimekaitsevahendina' }
      : { state: 'missing', label: 'Puudub', title: 'Registriväline väetis: vali materjali PRIA liik' };
  }
  return { state: 'missing', label: 'Puudub', title: 'Puudub PRIA registrinumber: seo registriga või märgi registriväliseks' };
}
