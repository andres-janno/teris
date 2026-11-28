import { describe, expect, it } from 'vitest';
import { isYaraCsvHeader, parseCsvRows, parseYaraSoilCsv } from './soilSampleCsvParser';

const HEADER = '"ORDER_NO","DATE_REC","DISTRIBUTOR","DIST_ADDRESS","DIST_ID","CROPNAME_1","FIELDREF","PLOT_NO","FARMER","FARMER_ADDRESS","CUST_ID","DAN","CUST_ORD_NO","pH-KCl","Boron (ppm)","Calcium (ppm)","Copper (ppm)","Iron (ppm)","Potassium (ppm)","K_INDEX","Magnesium (ppm)","MG_INDEX","Manganese (ppm)","Molybdenum (ppm)","Sodium (ppm)","Sulphur (ppm)","Zinc (ppm)","C.E.C. (meq/100g)","Sand (%)","Silt (%)","Clay (%)","Texture Class","Organic Matter (LOI) (%)","Phosphorus (ppm)","Organic Carbon (LOI) (%)"';
const ROW1 = '"KEV1-371/01","27/11/2025","KEVILI PÜ","Poovivõtja - MEELIS VÄRNIK","ES0008","TALINISU","61044404832","Proov 1","Loisu Agro OU","Reti Torva vald, Valgamaa","3205924","","","6.1","1.05","1206","1.8","533","144","","97","","68","0.05","14","5","1.3","8.4","48.51","42.93","8.56","SASILO","2.3","114","1.4"';
const ROW4 = '"KEV1-371/04","27/11/2025","KEVILI PÜ","Poovivõtja - MEELIS VÄRNIK","ES0008","TALINISU","61044404832","Proov 4","Loisu Agro OU","Reti Torva vald, Valgamaa","3205924","","","6.2","1.20","1553","1.7","458","143","","95","","55","0.02","16","5","1.7","11.3","54.67","39.26","6.07","SALO","3.1","164","1.8"';
const CSV = `﻿${HEADER}\r\n${ROW1}\r\n${ROW4}\r\n`;

describe('CSV read', () => {
  it('jutumärgid, koma väljas, kahekordne jutumärk, tühjad read', () => {
    expect(parseCsvRows('"a","b, c","d ""e"""\n\n1,2,3\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  });
});

describe('Yara CSV', () => {
  it('tunneb päise ära', () => {
    expect(isYaraCsvHeader(parseCsvRows(HEADER)[0])).toBe(true);
    expect(isYaraCsvHeader(['proovnr', 'xy_id'])).toBe(false);
  });
  it('loeb kasutaja näidisfaili', () => {
    const [s1, s4] = parseYaraSoilCsv(CSV);
    expect(s1).toMatchObject({
      sampleNumber: 'KEV1-371/01', orderNo: 'KEV1-371/01', sampleName: 'Proov 1', fieldCode: '61044404832',
      year: 2025, lab: 'YARA', cropName: 'TALINISU', geometry: null, sampledAt: null,
      ph: 6.1, boron: 1.05, calcium: 1206, copper: 1.8, iron: 533, potassium: 144, magnesium: 97, manganese: 68,
      molybdenum: 0.05, sodium: 14, sulphur: 5, zinc: 1.3, cec: 8.4, sand: 48.51, silt: 42.93, clay: 8.56,
      textureClass: 'SASILO', organicMatter: 2.3, phosphorus: 114, organicCarbon: 1.4, limeRequirement: null
    });
    expect(s4.sampleName).toBe('Proov 4');
    expect(s4.phosphorus).toBe(164);
  });
  it('vigane päis ja tühi fail annavad selge vea', () => {
    expect(() => parseYaraSoilCsv('a,b\n1,2')).toThrow('Yara');
    expect(() => parseYaraSoilCsv(HEADER)).toThrow('ühtegi proovi');
  });
});
