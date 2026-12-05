import { PRIA_ACTIVITY } from './pria';

// Artikli PRIA-ga seotud väljad (kogu info, mida kontroll vajab)
export type PriaArticleInfo = {
  priaRegister?: string | null;
  priaPlantProtectionId?: string | null;
  priaFertilizerId?: string | null;
  priaOffRegister?: boolean;
  cropVarietyId?: string | null;
};

// Mida artiklil PRIA eksportiks puudub (peegeldab server/pria/buildActivity materjalireegleid)
export function articlePriaGaps(activity: string, a: PriaArticleInfo): string[] {
  const reg = a.priaRegister ?? null;
  switch (activity) {
    case PRIA_ACTIVITY.PLANT_PROTECTION: {
      // Register tühi või registritoode → vaja registrinumbrit või registriväliseks märget
      if ((!reg || reg === 'Taimekaitsevahendid registrist') && !a.priaPlantProtectionId && !a.priaOffRegister)
        return ['Artiklil puudub PRIA registrinumber (või märgi registriväliseks)'];
      return [];
    }
    case PRIA_ACTIVITY.FERTILIZING:
    case PRIA_ACTIVITY.LIMING: {
      const isRegistry = !reg || reg === (activity === PRIA_ACTIVITY.LIMING ? 'Lubiväetis registrist' : 'Väetis registrist');
      if (isRegistry && !a.priaFertilizerId)
        return [a.priaOffRegister ? 'Registriväline väetis — vali artiklil väetise liik' : 'Artiklil puudub PRIA registrinumber'];
      return [];
    }
    case PRIA_ACTIVITY.SOWING:
      return !reg && !a.cropVarietyId ? ['Artiklil puudub sordiregister'] : [];
    default:
      return [];
  }
}
