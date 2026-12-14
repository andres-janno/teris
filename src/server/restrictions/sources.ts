// src/server/restrictions/sources.ts — põllupiirangute allikad: riigi avalikud WFS kihid (gsavalik.envir.ee).
// Kontrollitud 14.12.2026; kihtide/väljade muutus annab hooajale veateate (vanad numbrid jäävad).
import type { RestrictionKind, RestrictionSourceInfo } from '../../types/restrictions.ts';

type Props = Record<string, unknown>;
const str = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());
const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export interface RestrictionSource {
  kind: RestrictionKind;
  typeName: string;
  shape: 'area' | 'line';
  describe(p: Props): RestrictionSourceInfo;
}

const zone = (p: Props): RestrictionSourceInfo => ({ name: str(p.objekti_nimetus), code: str(p.kood), widthM: num(p.ulatus_m), note: str(p.voondi_nimetus) });

export const RESTRICTION_SOURCES: RestrictionSource[] = [
  { kind: 'WATER_PROTECTION', typeName: 'kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND', shape: 'area', describe: zone },
  { kind: 'FERTILIZER_PPP_BAN', typeName: 'kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD', shape: 'area', describe: zone },
  { kind: 'UNPROTECTED_GROUNDWATER', typeName: 'maaamet:pv_kaitsmata', shape: 'area', describe: () => ({ name: null, code: null, widthM: null, note: null }) },
  { kind: 'KARST', typeName: 'maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali', shape: 'area',
    describe: (p) => ({ name: str(p.nimi), code: str(p.kood), widthM: null, note: str(p.kirjeldus) ?? str(p.objekt) }) },
  { kind: 'DRAINAGE_AREA', typeName: 'pta:msr_vork', shape: 'area',
    describe: (p) => ({ name: str(p.ehitise_nimi), code: str(p.ms_kood), widthM: null, note: str(p.nahtuse_seletus_lyhi) }) },
  { kind: 'DITCH', typeName: 'pta:msr_eesvool', shape: 'line',
    describe: (p) => ({ name: str(p.vnimi) ?? str(p.ehitise_nimi), code: str(p.ms_kood), widthM: null, note: str(p.nahtuse_seletus_lyhi) }) }
];
