// @vitest-environment jsdom
// Põllutööde vahelehed: PRIA vaheleht ainult siis, kui platvormi PRIA režiim pole „väljas“.
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorksTabs } from './WorksTabs';
import type { AuthUser } from '../types/auth';

const user = (priaEnabled: boolean) => ({ id: 'u', username: 'u', personalCodeMasked: null, personalCodeCountry: 'EST', priaEnabled }) as unknown as AuthUser;
const render = (priaEnabled: boolean) => renderToStaticMarkup(createElement(WorksTabs, {
  board: createElement('div', null, 'TAHVEL'), tab: 'board', onTabChange: () => {}, year: 2026, availableYears: [2026], onSelectYear: () => {}, onOpenWork: () => {},
  user: user(priaEnabled), onUserChange: () => {}
}));

describe('WorksTabs', () => {
  it('režiim väljas: ainult tahvel, PRIA vahelehte pole', () => {
    const html = render(false);
    expect(html).toContain('TAHVEL');
    expect(html).not.toContain('PRIA');
  });

  it('režiim sees: vahelehed Tööd ja PRIA', () => {
    const html = render(true);
    expect(html).toContain('TAHVEL');
    expect(html).toContain('PRIA');
  });
});
