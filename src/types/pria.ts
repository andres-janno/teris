// src/types/pria.ts — PRIA ekspordi API tüübid (server: src/server/pria/*).
export type PriaEntryStatus = 'READY' | 'CHANGED' | 'SENT' | 'ERROR' | 'BLOCKED' | 'PENDING_DELETE' | 'EXCLUDED';
export type PriaBlocker = { message: string; target: 'ENTRY' | 'ARTICLE' | 'FIELD_LINK' | 'WORK_TYPE'; articleId?: string };
export type PriaAccess =
  | { state: 'OK' | 'VIEW_ONLY'; clientId: number; clientName: string; rights: string; senderName: string }
  | { state: 'NOT_CONFIGURED' | 'NO_PERSONAL_CODE' | 'NO_CLIENT' | 'NO_RIGHTS' | 'UNAVAILABLE'; message: string; clients?: { id: number; name: string; registryCode: string | null }[] };
export type PriaOverviewRow = { key: string; entryId: string | null; fieldWorkId: string | null; syncIds: string[]; seasonId: number | null; fieldName: string; workName: string; date: string;
  areaHa: number | null; parts: number; status: PriaEntryStatus; blockers: PriaBlocker[]; errors: string[]; sentAt: string | null; adjusted: boolean };
export type PriaOnlyActivity = { exchangeId: string; fieldExchangeId: string; fieldNo: string | null; tegevus: string; tegevusName: string | null; date: string; pindala: number };
export type PriaOverview = { rows: PriaOverviewRow[]; fetchedAt: string | null; fetchedBy: string | null; needsLink: number; priaOnly: PriaOnlyActivity[] };
export type PriaFetchSummary = { fields: number; autoLinked: number; unlinkedRemoved: number; needsLink: number; activitiesLinked: number; priaOnly: number; phosphorusFilled: number };
export type PriaSendResult = { added: number; updated: number; deleted: number; failed: number; skipped: number; aborted: string | null; errors: { workEntryId: string | null; message: string }[] };
export type PriaFieldLinks = {
  seasons: { seasonId: number; fieldName: string; num: string | null; fieldCode: string; areaHa: number; geometry: GeoJSON.Geometry; priaFieldId: string | null; linkMode: 'AUTO' | 'CONFIRMED' | 'MANUAL' | null }[];
  priaFields: { id: string; fieldNo: string; blockId: string | null; areaHa: number; geometry: GeoJSON.Geometry }[];
  suggestions: { seasonId: number; priaFieldId: string; overlap: number; sameNumber: boolean }[];
  locked: boolean; // hooaeg on lukus: sidumist muuta ei saa
};
export type PriaRegistryKind = 'PLANT_PROTECTION' | 'FERTILIZER' | 'VARIETY';
export type PriaRegistryItem = { id: string; name: string; regNo: string; detail: string; active: boolean };
export type PriaRegistryMatch = { kind: PriaRegistryKind; targetId: string; targetName: string; registryId: string; registryName: string; regNo: string; confidence: 'EXACT' | 'LIKELY' };
export type PriaClassifierOption = { code: string; name: string };
export type PriaEntryState = { status: PriaEntryStatus; blockers: PriaBlocker[]; errors: string[]; sentAt: string | null } | null;
