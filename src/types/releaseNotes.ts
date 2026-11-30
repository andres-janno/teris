// src/types/releaseNotes.ts — jagatud tüübid ja konstandid väljalaske märkmetele (server, admin, kliendirakendus).

export type ReleaseNoteCategory = 'FEATURE' | 'FIX' | 'IMPROVEMENT';
export type ReleaseNoteStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ReleaseNoteAudience = 'ALL_ACTIVE_USERS' | 'TENANT_ADMINS';
export type ReleaseNoteDeliveryStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface ReleaseNoteItem {
  id: string;
  category: ReleaseNoteCategory;
  area?: string;
  text: string;
}

export interface ReleaseNoteSourceCommit {
  hash: string;
  subject: string;
  date?: string;
}

export interface ChangelogEntry {
  commit?: string;
  date?: string;
  type: ReleaseNoteCategory;
  area?: string;
  text: string;
}

export interface ReleaseNoteDeliveryCounts {
  total: number;
  pending: number;
  sent: number;
  failed: number;
}

export interface ReleaseNoteDeliveryRow {
  id: string;
  email: string;
  displayName: string | null;
  tenantName: string | null;
  status: ReleaseNoteDeliveryStatus;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface PlatformReleaseNoteRow {
  id: string;
  version: string;
  title: string;
  summary: string | null;
  items: ReleaseNoteItem[];
  sourceCommits: ReleaseNoteSourceCommit[];
  fromCommit: string | null;
  toCommit: string | null;
  status: ReleaseNoteStatus;
  publishedAt: string | null;
  publishedBy: string | null;
  emailAudience: ReleaseNoteAudience | null;
  emailQueuedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  deliveryCounts: ReleaseNoteDeliveryCounts;
}

export interface ClientReleaseNote {
  id: string;
  version: string;
  title: string;
  summary: string | null;
  items: ReleaseNoteItem[];
  publishedAt: string;
}

export interface ClientReleaseNotesPayload {
  releases: ClientReleaseNote[];
  unreadCount: number;
  hasUnread: boolean;
  receiveReleaseNotes: boolean;
}

export const RELEASE_NOTE_CATEGORIES: readonly ReleaseNoteCategory[] = ['FEATURE', 'IMPROVEMENT', 'FIX'] as const;

export const RELEASE_NOTE_CATEGORY_LABELS: Record<ReleaseNoteCategory, { singular: string; plural: string }> = {
  FEATURE: { singular: 'Uus võimalus', plural: 'Uued võimalused' },
  IMPROVEMENT: { singular: 'Täiustus', plural: 'Täiustused' },
  FIX: { singular: 'Parandus', plural: 'Parandused' }
};

export const RELEASE_NOTE_AUDIENCE_LABELS: Record<ReleaseNoteAudience, string> = {
  ALL_ACTIVE_USERS: 'Kõik aktiivsete ettevõtete kasutajad',
  TENANT_ADMINS: 'Ainult ettevõtete adminid'
};

export const RELEASE_NOTE_DELIVERY_STATUS_LABELS: Record<ReleaseNoteDeliveryStatus, string> = {
  PENDING: 'Ootel',
  SENT: 'Saadetud',
  FAILED: 'Ebaõnnestus'
};

export const RELEASE_NOTE_STATUS_LABELS: Record<ReleaseNoteStatus, string> = {
  DRAFT: 'Mustand',
  PUBLISHED: 'Avaldatud',
  ARCHIVED: 'Arhiveeritud'
};

// Terise menüü järjekorras valdkonnad (moodulid); vt .claude/CLAUDE.md.
export const RELEASE_NOTE_AREAS: readonly string[] = [
  'Kaart',
  'Põllud',
  'Kultuurid',
  'Külvikord',
  'Põllutööd',
  'Laoarvestus',
  'Tehnika',
  'Sõidud',
  'Taristu',
  'Isikud',
  'Ilm',
  'Hooajad',
  'AI ühendus',
  'Kasutajaliides',
  'Juhend'
];

export const RELEASE_NOTE_NO_AREA_LABEL = 'Muu';

export interface ReleaseNoteCategoryGroup<T extends ReleaseNoteItem = ReleaseNoteItem> {
  category: ReleaseNoteCategory;
  label: string;
  items: T[];
}

export interface ReleaseNoteAreaGroup<T extends ReleaseNoteItem = ReleaseNoteItem> {
  /** Valdkonna väärtus nagu punktil (tühi = valdkond puudub). */
  area: string;
  label: string;
  categories: ReleaseNoteCategoryGroup<T>[];
}

function areaRank(area: string): number {
  if (!area) return Number.MAX_SAFE_INTEGER;
  const idx = RELEASE_NOTE_AREAS.indexOf(area);
  return idx >= 0 ? idx : RELEASE_NOTE_AREAS.length;
}

/**
 * Rühmitab punktid esmalt valdkonna (mooduli) järgi Terise menüü järjekorras,
 * seejärel liigi järgi (uus võimalus → täiustus → parandus). Tundmatud valdkonnad
 * tulevad pärast tuntuid tähestiku järjekorras, valdkonnata punktid viimasena.
 * Rühma sees säilib punktide algne järjekord.
 */
export function groupReleaseNoteItems<T extends ReleaseNoteItem>(items: readonly T[]): ReleaseNoteAreaGroup<T>[] {
  const byArea = new Map<string, T[]>();
  for (const it of items) {
    const area = it.area?.trim() ?? '';
    const list = byArea.get(area);
    if (list) list.push(it);
    else byArea.set(area, [it]);
  }
  return [...byArea.entries()]
    .sort(([a], [b]) => areaRank(a) - areaRank(b) || a.localeCompare(b, 'et'))
    .map(([area, list]) => ({
      area,
      label: area || RELEASE_NOTE_NO_AREA_LABEL,
      categories: RELEASE_NOTE_CATEGORIES.map((category) => ({
        category,
        label: RELEASE_NOTE_CATEGORY_LABELS[category].plural,
        items: list.filter((i) => i.category === category)
      })).filter((g) => g.items.length > 0)
    }));
}
