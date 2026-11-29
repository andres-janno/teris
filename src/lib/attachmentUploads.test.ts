import { describe, expect, it } from 'vitest';
import { failedCount, isIdle, nextWaiting, uploadsReducer, type UploadItem } from './attachmentUploads';

const item = (key: string, p: Partial<UploadItem> = {}): UploadItem =>
  ({ key, fileName: `${key}.jpg`, kind: null, previewUrl: null, status: 'processing', progress: 0, error: null, ...p });

describe('uploadsReducer', () => {
  it('add → ready → start → progress → remove', () => {
    let s = uploadsReducer([], { type: 'add', item: item('a') });
    expect(s[0].status).toBe('processing');
    s = uploadsReducer(s, { type: 'ready', key: 'a', kind: 'IMAGE', previewUrl: 'blob:x' });
    expect(s[0]).toMatchObject({ status: 'waiting', kind: 'IMAGE', previewUrl: 'blob:x' });
    s = uploadsReducer(s, { type: 'start', key: 'a' });
    expect(s[0].status).toBe('uploading');
    s = uploadsReducer(s, { type: 'progress', key: 'a', progress: 1.7 });
    expect(s[0].progress).toBe(1);
    s = uploadsReducer(s, { type: 'remove', key: 'a' });
    expect(s).toEqual([]);
  });
  it('fail → retry: viga tühjeneb ja ootab uuesti; teisi ridu ei puutu', () => {
    let s = [item('a', { status: 'uploading' }), item('b', { status: 'waiting' })];
    s = uploadsReducer(s, { type: 'fail', key: 'a', error: 'Võrk katkes' });
    expect(s[0]).toMatchObject({ status: 'error', error: 'Võrk katkes' });
    expect(s[1].status).toBe('waiting');
    s = uploadsReducer(s, { type: 'retry', key: 'a' });
    expect(s[0]).toMatchObject({ status: 'waiting', error: null, progress: 0 });
  });
});

describe('järjekord', () => {
  const items = [item('a', { status: 'uploading' }), item('b', { status: 'waiting' }), item('c', { status: 'waiting' }), item('d', { status: 'waiting' })];
  it('nextWaiting arvestab töötavaid ja piiri', () => {
    expect(nextWaiting(items, 1, 2).map((i) => i.key)).toEqual(['b']);
    expect(nextWaiting(items, 0, 2).map((i) => i.key)).toEqual(['b', 'c']);
    expect(nextWaiting(items, 2, 2)).toEqual([]);
  });
  it('isIdle ja failedCount', () => {
    expect(isIdle([])).toBe(true);
    expect(isIdle([item('a', { status: 'error' })])).toBe(true);
    expect(isIdle(items)).toBe(false);
    expect(isIdle([item('p')])).toBe(false); // töötlemisel
    expect(failedCount([item('a', { status: 'error' }), item('b', { status: 'waiting' })])).toBe(1);
  });
});
