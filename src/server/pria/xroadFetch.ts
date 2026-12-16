// src/server/pria/xroadFetch.ts — fetch turvaserverile: usaldab turvaserveri sertifikaati ja esitab Terise kliendisertifikaadi (mTLS).
// fetch ja Agent peavad olema samast undici paketist: Node'i sisseehitatud fetch ei tööta undici 8 Agentiga
// („invalid onRequestStart method“).
import fs from 'node:fs';
import path from 'node:path';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';

export const XROAD_TLS_DIR = '/etc/teris/xroad';

/** Failid loetakse esimesel https-päringul ja jäävad mällu: sertifikaadi vahetus nõuab teenuse taaskäivitust. */
export function createXroadFetch(dir: string): typeof fetch {
  let agent: Agent | undefined;
  const tlsAgent = () => (agent ??= new Agent({
    connect: {
      ca: fs.readFileSync(path.join(dir, 'xroad-ss.pem')),
      cert: fs.readFileSync(path.join(dir, 'teris-xroad.crt')),
      key: fs.readFileSync(path.join(dir, 'teris-xroad.key'))
    }
  }));
  return (async (url: string | URL, init?: RequestInit) => {
    // http = turvaserver SSH-tunneli taga, sertifikaate pole vaja
    const dispatcher = new URL(url).protocol === 'https:' ? tlsAgent() : undefined;
    return undiciFetch(url, { ...(init as UndiciRequestInit), dispatcher });
  }) as unknown as typeof fetch;
}

export const xroadFetch = createXroadFetch(process.env.XROAD_TLS_DIR || XROAD_TLS_DIR);
