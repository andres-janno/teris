import { describe, expect, it } from 'vitest';
import { escapeHtml } from './escapeHtml';

describe('escapeHtml', () => {
  it('varjestab erimärgid', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  });
  it('tavaline tekst jääb samaks', () => {
    expect(escapeHtml('Proov 1 Õ')).toBe('Proov 1 Õ');
  });
});
