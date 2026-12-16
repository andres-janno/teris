// @vitest-environment node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createXroadFetch } from './xroadFetch';

let dir: string;
let server: https.Server;
let url: string;

function selfSigned(cn: string, key: string, crt: string) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${cn}`,
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', path.join(dir, key), '-out', path.join(dir, crt)], { stdio: 'ignore' });
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xroad-tls-'));
  selfSigned('turvaserver', 'ss.key', 'xroad-ss.pem');
  selfSigned('teris-klient', 'teris-xroad.key', 'teris-xroad.crt');
  const read = (f: string) => fs.readFileSync(path.join(dir, f));
  server = https.createServer({ key: read('ss.key'), cert: read('xroad-ss.pem'), ca: read('teris-xroad.crt'), requestCert: true, rejectUnauthorized: true },
    (req, res) => res.end(JSON.stringify({ cn: (req.socket as TLSSocket).getPeerCertificate().subject.CN, client: req.headers['x-road-client'] })));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

afterAll(() => {
  server?.closeAllConnections();
  server?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('xroadFetch', () => {
  it('usaldab turvaserveri sertifikaati ja esitab kliendisertifikaadi', async () => {
    const res = await createXroadFetch(dir)(url, { headers: { 'X-Road-Client': 'a/b/c/d' }, signal: AbortSignal.timeout(5000) });
    expect(await res.json()).toEqual({ cn: 'teris-klient', client: 'a/b/c/d' });
  });

  it('puuduv sertifikaadifail annab failinimega vea', async () => {
    await expect(createXroadFetch(path.join(dir, 'puudub'))(url)).rejects.toThrow('xroad-ss.pem');
  });

  it('http aadress (SSH-tunnel) sertifikaate ei vaja', async () => {
    const plain = http.createServer((_req, res) => res.end('ok'));
    await new Promise<void>((r) => plain.listen(0, '127.0.0.1', r));
    try {
      const res = await createXroadFetch(path.join(dir, 'puudub'))(`http://127.0.0.1:${(plain.address() as AddressInfo).port}/`);
      expect(await res.text()).toBe('ok');
    } finally {
      plain.closeAllConnections();
      plain.close();
    }
  });
});
