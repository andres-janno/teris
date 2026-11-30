import { describe, it, expect } from 'vitest';
import { helpHtmlToText } from './reports.ts';

describe('helpHtmlToText', () => {
  it('pealkirjad, loendid ja olemid lihttekstiks', () => {
    const html = '<h2>Laoarvestus</h2><p>Ava <b>Laoarvestus</b>&nbsp;→ Laod.</p><ul><li>Esimene</li><li>Teine &amp; kolmas</li></ul>';
    expect(helpHtmlToText(html)).toBe('## Laoarvestus\nAva Laoarvestus → Laod.\n\n- Esimene\n- Teine & kolmas');
  });

  it('skriptid ja stiilid eemaldatakse', () => {
    expect(helpHtmlToText('<style>p{}</style><p>Tekst</p><script>x()</script>')).toBe('Tekst');
  });
});
