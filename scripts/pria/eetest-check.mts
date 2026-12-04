// scripts/pria/eetest-check.mts — PRIA ee-testi käsitsi kontroll X-tee kaudu (kasuta, kui X-tee ligipääs on olemas).
// Käivitus: set -a && . ./.env && set +a && npx tsx scripts/pria/eetest-check.mts <isikukood> <klientId> <aasta>
// Platvormi PRIA režiim peab olema xroadTest (adminis „X-tee test (ee-test)“). Skript teeb päris PRIA päringuid ja lisab ning kustutab ühe testtegevuse.
// Samm-sammult: esindatavad → põllud → tegevuse lisamine (oma UUID) → sama POST uuesti (kas tekib duplikaat?)
// → ülekirjutamine → kustutamine. Prindib iga vastuse toorkujul.
//
// Kontrollitavad punktid (plaani „Teadaolevad ebakindlused“ tabel); kui tulemus erineb, muuda ainult tabelis nimetatud kohta:
//  1. Otspunktide teed (/esindatavad, /pollud, /tegevus)  → src/server/pria/paths.ts (PRIA_PATHS)
//  2. `algus`/`lopp` vorming (ms 1970 UTC vs muu)          → toPriaTime() failis paths.ts
//  3. `lisaomadused` kuju (objekt vs massiiv)              → wrapExtras() failis buildActivity.ts
//  4. POST korduse käitumine sama andmevahetuseId-ga       → sync.ts (resolveUncertain)
//  5. DELETE parameetrid (korduv andmevahetuseId vs muu)   → XRoadTransport.deleteActivities
//  6. PRIA veakoodid valideerimisvigadel (VIGA_xxx)        → mockTransport.ts, et aseaine käituks samamoodi
import { XRoadTransport } from '../../src/server/pria/transport.ts';
import { getPriaSettings, settingsProblem } from '../../src/server/pria/settings.ts';
import { tallinnMs } from '../../src/server/pria/time.ts';

const [code, clientArg, yearArg] = process.argv.slice(2);
if (!code || !clientArg || !yearArg) { console.error('Kasutus: eetest-check.mts <isikukood> <klientId> <aasta>'); process.exit(1); }
const settings = await getPriaSettings();
if (settings.mode !== 'xroadTest') { console.error('Platvormi PRIA režiim peab olema „X-tee test (ee-test)“'); process.exit(1); }
const problem = settingsProblem(settings);
if (problem) { console.error(problem); process.exit(1); }
const t = new XRoadTransport(settings);
const u = { country: 'EST', personalCode: code };
const clientId = Number(clientArg), year = Number(yearArg);
const show = (title: string, v: unknown) => console.log(`\n=== ${title}\n${JSON.stringify(v, null, 2)?.slice(0, 4000)}`);

show('Esindatavad', await t.represented(u));
const fields = await t.fields(u, clientId, year);
show(`Põllud (${fields.length}), esimene`, fields[0]);
if (!fields.length) process.exit(0);
const f = fields[0];
const id = crypto.randomUUID();
const day = `${year}-05-15`;
const act = {
  poldAndmevahetuseId: f.andmevahetuseId, andmevahetuseId: id, algus: tallinnMs(day, 0, 0), lopp: tallinnMs(day, 23, 59),
  pindala: Math.min(1, f.poldPindala), tegevus: 'SEIRE', markused: 'Teris ee-test',
  lisaomadused: { seire: [{ tulemid: [{ seireLiik: 'SUNDMUSED', syndmus: 'OSALINE_HAVING' }] }] }
};
show('POST', await t.saveActivities(u, 'POST', clientId, year, [act]));
show('POST sama ID-ga uuesti', await t.saveActivities(u, 'POST', clientId, year, [act]));
show('GET põllu tegevused', (await t.activities(u, clientId, year, f.andmevahetuseId)).filter((a) => a.markused === 'Teris ee-test'));
show('PUT', await t.saveActivities(u, 'PUT', clientId, year, [{ ...act, markused: 'Teris ee-test (muudetud)' }]));
show('DELETE', await t.deleteActivities(u, clientId, year, [id]));
show('GET pärast kustutamist', (await t.activities(u, clientId, year, f.andmevahetuseId)).filter((a) => a.markused?.startsWith('Teris ee-test')));
