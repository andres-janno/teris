import { describe, expect, it } from 'vitest';
import { parseYaraPdfRatings } from './yaraPdfRatings';

const page1 = (n: string, extra: string) => `Analüüsi tulemused (Muld)
Klient Loisu Agro OU
Põllu tunnus 61044404832 - Proov 1 Saatmise
kuupäev
27/11/2025 ( Analüüsi kuupäev: 16/12/2025 )
( Proovi võtmise kuupäev: 30/10/2025 )
Tellimuse
number
${n}
Kultuur TALINISU
Analüüsid Tulemused Võrreldav
väärtus
Hinnang Kommentaarid
pH-KCl 6.1
Fosfor (ppm) 114
Kaalium (ppm) 144 121 Normis
Väävel (ppm) 5 15 Väga madal PRIORITY FOR TREATMENT.
Boor (ppm) 1.05 1.60 Madal Consider treatment with boron.
${extra}
C.E.C. katioonide
neelamisvõime
(meq/100g)
8.4 15.0 Madal Cation Exchange Capacity indicates a low nutrient holding
Orgaaniline aine (LOI)(%) 2.3 3.0 Veidi madal Slightly low.
Orgaaniline süsinik
(LOI)(%)
1.4 1.7 Veidi madal Slightly Low (See Organic Matter comment).
Lehekülg : 1 / 3 Anlüüsi kuupäev : 16/12/2025
Analüüsi tulemused (Muld)
Tellimuse
number
${n}
Kultuur TALINISU
Mulla koostis
Liiv (L) 48.51
Lehekülg : 3 / 3
`;

describe('parseYaraPdfRatings', () => {
  it('loeb iga proovi hinnangud ja kuupäeva tellimuse numbri järgi', () => {
    const res = parseYaraPdfRatings(page1('KEV1-371/01', '') + page1('KEV1-371/02', 'Naatrium (ppm) 14 90 Väga madal Not a problem.'));
    expect(res.map((r) => r.orderNo)).toEqual(['KEV1-371/01', 'KEV1-371/02']);
    expect(res[0].sampledAt).toBe('2025-10-30');
    expect(res[0].ratings).toEqual({
      potassium: { reference: 121, rating: 'Normis' },
      sulphur: { reference: 15, rating: 'Väga madal' },
      boron: { reference: 1.6, rating: 'Madal' },
      cec: { reference: 15, rating: 'Madal' },
      organicMatter: { reference: 3, rating: 'Veidi madal' },
      organicCarbon: { reference: 1.7, rating: 'Veidi madal' }
    });
    expect(res[0].ratings.ph).toBeUndefined(); // võrdlusväärtuseta näitaja jääb välja
    expect(res[1].ratings.sodium).toEqual({ reference: 90, rating: 'Väga madal' });
  });

  it('muu PDF annab tühja tulemuse', () => {
    expect(parseYaraPdfRatings('Saateleht nr 123\nKokku 10 t')).toEqual([]);
  });
});
