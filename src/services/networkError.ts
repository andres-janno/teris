// src/services/networkError.ts — ühenduse katkemine tavalise ebaõnnestunud vastusena.
// Nii läheb see sama teed nagu serveri viga: errorTextOf lisab põhjuse päringu enda teatele („Kande kustutamine ebaõnnestus. …“).
import { NETWORK_ERROR_CODE } from './apiErrorDetails.ts';

/** fetch, mis ühenduse vea korral annab 503 vastuse koodiga NETWORK. Katkestatud päring (AbortError) visatakse edasi. */
export async function fetchOrOffline(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if ((err as { name?: unknown } | null)?.name === 'AbortError') throw err;
    return new Response(JSON.stringify({ code: NETWORK_ERROR_CODE }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
}
