// src/services/pppFormat.ts — taimekaitse kontrolli teadete esitus (klient): järjestus, rühmitus, loendurid, tooltip.
import { PPP_CODE_LABEL, type PppMessage } from '../types/ppp.ts';

export const pppCounts = (ms: readonly PppMessage[]) => ({
  errors: ms.filter((m) => m.severity === 'error').length,
  warnings: ms.filter((m) => m.severity === 'warning').length
});

export const pppHasError = (ms: readonly PppMessage[] | undefined): boolean => !!ms?.some((m) => m.severity === 'error');

/** Punased enne kollaseid, muidu algne järjestus. */
export const sortPppMessages = (ms: readonly PppMessage[]): PppMessage[] =>
  [...ms].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));

export interface PppGroup { productId: string | null; productName: string | null; messages: PppMessage[] }

/** Teated toote kaupa (üldised teated ilma tootenimeta esimesena), igas grupis punased enne. */
export function groupPppMessages(ms: readonly PppMessage[]): PppGroup[] {
  const groups = new Map<string, PppGroup>();
  for (const m of sortPppMessages(ms)) {
    const key = m.productId ?? '';
    if (!groups.has(key)) groups.set(key, { productId: m.productId, productName: m.productName, messages: [] });
    groups.get(key)!.messages.push(m);
  }
  return [...groups.values()].sort((a, b) => (a.productId === null ? -1 : 0) - (b.productId === null ? -1 : 0));
}

/** Tooltipi tekst nimekirja märgile: üks rida teate kohta, tootenimega. */
export const pppTooltip = (ms: readonly PppMessage[]): string =>
  sortPppMessages(ms).map((m) => `${m.severity === 'error' ? '●' : '○'} ${m.productName ? `${m.productName}: ` : ''}${m.message}`).join('\n');

/** Kokkuvõte põhjuste kaupa, nt 'Kultuur pole lubatud: 3' (kokkuvõtetele). */
export function pppCodeCounts(ms: readonly PppMessage[], severity: 'error' | 'warning'): { code: string; label: string; count: number }[] {
  const c = new Map<string, number>();
  for (const m of ms) if (m.severity === severity) c.set(m.code, (c.get(m.code) ?? 0) + 1);
  return [...c.entries()].map(([code, count]) => ({ code, label: PPP_CODE_LABEL[code as keyof typeof PPP_CODE_LABEL] ?? code, count })).sort((a, b) => b.count - a.count);
}
