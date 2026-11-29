import { describe, expect, it } from 'vitest';
import { contentDisposition, parseAttachmentPatch, parseUploadFields } from './attachments';

describe('parseUploadFields', () => {
  const ok = { ownerType: 'soilSample', ownerId: '5' };
  it('kehtiv omanik, asukoht, aeg ja mõõdud', () => {
    const r = parseUploadFields({ ...ok, takenAt: '2026-06-12T11:05:33.000Z', location: '{"type":"Point","coordinates":[25.9,58.1]}', width: '2560', height: '1920', description: ' Leht ' });
    expect(r).toMatchObject({ owner: { type: 'soilSample', id: 5 }, description: 'Leht', width: 2560, height: 1920, location: { type: 'Point', coordinates: [25.9, 58.1] } });
    expect((r as { takenAt: Date }).takenAt.toISOString()).toBe('2026-06-12T11:05:33.000Z');
  });
  it('vead', () => {
    expect(parseUploadFields({ ownerType: 'field', ownerId: '1' })).toEqual({ error: 'Omanik on määramata või vigane' });
    expect(parseUploadFields({ ownerType: 'vehicle', ownerId: '../x' })).toEqual({ error: 'Omanik on määramata või vigane' });
    expect(parseUploadFields({ ...ok, location: 'ei-json' })).toEqual({ error: 'Vigane asukoht' });
    expect(parseUploadFields({ ...ok, location: '{"type":"Point","coordinates":[999,1]}' })).toEqual({ error: 'Vigane asukoht' });
    expect(parseUploadFields({ ...ok, takenAt: 'eile' })).toEqual({ error: 'Vigane pildistamise aeg' });
  });
  it('valikulised väljad puuduvad → null', () => {
    expect(parseUploadFields(ok)).toMatchObject({ description: null, takenAt: null, location: null, width: null, height: null });
  });
});

describe('parseAttachmentPatch', () => {
  it('ainult kirjeldus', () => {
    expect(parseAttachmentPatch({ description: ' uus ' })).toEqual({ description: 'uus' });
    expect(parseAttachmentPatch({ description: null })).toEqual({ description: null });
    expect(parseAttachmentPatch({ description: '' })).toEqual({ description: null });
  });
  it('vead', () => {
    expect(parseAttachmentPatch({})).toEqual({ error: 'Muuta saab ainult kirjeldust' });
    expect(parseAttachmentPatch({ description: 5 })).toEqual({ error: 'Vigane kirjeldus' });
    expect(parseAttachmentPatch({ description: 'x'.repeat(501) })).toEqual({ error: 'Kirjeldus on liiga pikk (kuni 500 märki)' });
    expect(parseAttachmentPatch(null as never)).toEqual({ error: 'Vigane päring' });
  });
});

describe('contentDisposition', () => {
  it('ASCII nimi ja UTF-8 variant', () => {
    expect(contentDisposition('Mulla analüüs.pdf', 'inline')).toBe(`inline; filename="Mulla anal__s.pdf"; filename*=UTF-8''Mulla%20anal%C3%BC%C3%BCs.pdf`);
    expect(contentDisposition('a"b\\c.jpg', 'attachment')).toBe(`attachment; filename="a_b_c.jpg"; filename*=UTF-8''a%22b%5Cc.jpg`);
  });
});
