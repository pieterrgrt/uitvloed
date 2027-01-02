import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { openDatabase } from '../src/db.mjs';
import { maakApp, maakRemmer } from '../src/app.mjs';

const boeken = [
  { nummer: 7, titel: 'De stille kade', auteur: 'Marieke Vondel', status: 'pre-order', preorders: 412 },
  { nummer: 6, titel: 'Nachtwacht in juli', auteur: 'Joost Berghuis', status: 'verschenen' },
  { nummer: 5, titel: 'Voorbij', auteur: 'A', status: 'pre-order', einddatum: '2020-01-31' },
];
const mails = [];
const groteCss = 'body{color:#222}\n'.repeat(200);
let server, basis, db;
let mailStuk = false;

before(async () => {
  const site = mkdtempSync(join(tmpdir(), 'uv-site-'));
  mkdirSync(join(site, 'reeks'));
  writeFileSync(join(site, 'index.html'), '<h1>Vandaag</h1>');
  writeFileSync(join(site, 'reeks', 'index.html'), '<h1>De reeks</h1>');
  writeFileSync(join(site, '404.html'), '<h1>Niet gevonden</h1>');
  writeFileSync(join(site, 'sitemap.xml'), '<urlset><url><loc>https://uitvloed.nl/reeks/</loc></url></urlset>');
  writeFileSync(join(site, 'robots.txt'), 'User-agent: *\n');
  writeFileSync(join(site, 'groot.css'), groteCss);
  writeFileSync(join(site, 'letter.woff2'), 'letter');
  db = openDatabase(':memory:');
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  basis = `http://localhost:${server.address().port}`;
  const mailer = { async stuur(m) { if (mailStuk) throw new Error('stuk'); mails.push(m); } };
  server.on('request', maakApp({ db, mailer, boeken, basisUrl: basis, siteMap: site }));
});
after(() => { server.close(); db.sluiten(); });

// Ruwe HTTP-aanvraag zonder automatische decompressie, om ETag en inhoudscodering te controleren.
const ruw = (pad, { headers = {}, method = 'GET' } = {}) => new Promise((resolve, reject) => {
  const verzoek = request(basis + pad, { method, headers }, (res) => {
    const stukken = [];
    res.on('data', (deel) => stukken.push(deel));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(stukken) }));
  });
  verzoek.on('error', reject);
  verzoek.end();
});

const post = (pad, body, { cookie, origin = basis, method = 'POST' } = {}) => fetch(basis + pad, {
  method, body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
});

async function inloggen(email) {
  const r = await post('/api/inloggen', { email, terug: '/reeks/07-de-stille-kade/' });
  assert.equal(r.status, 200);
  const token = /token=([\w-]+)/.exec(mails.at(-1).tekst)[1];
  const b = await post('/api/inloggen/bevestig', { token });
  assert.equal(b.status, 200);
  const data = await b.json();
  return { cookie: b.headers.get('set-cookie').split(';')[0], data, token };
}

test('levert de site en een 404-pagina', async () => {
  assert.match(await (await fetch(basis + '/')).text(), /Vandaag/);
  assert.match(await (await fetch(basis + '/reeks/')).text(), /De reeks/);
  const omleiding = await fetch(basis + '/reeks', { redirect: 'manual' });
  assert.equal(omleiding.status, 301);
  const weg = await fetch(basis + '/bestaat-niet/');
  assert.equal(weg.status, 404);
  assert.match(await weg.text(), /Niet gevonden/);
  assert.equal((await fetch(basis + '/%2e%2e/%2e%2e/etc/passwd')).status, 404);
});

test('levert sitemap.xml en robots.txt met het juiste inhoudstype', async () => {
  const sitemap = await fetch(basis + '/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  assert.match(await sitemap.text(), /\/reeks\//);
  const robots = await fetch(basis + '/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
});

test('tellers tonen alleen pre-orderboeken, met de startwaarde', async () => {
  assert.deepEqual(await (await fetch(basis + '/api/tellers')).json(), { 5: 0, 7: 412 });
});

test('inloggen met een link, pre-order plaatsen en annuleren', async () => {
  const { cookie, data, token } = await inloggen('Lezer@Voorbeeld.nl ');
  assert.equal(data.email, 'lezer@voorbeeld.nl');
  assert.equal(data.terug, '/reeks/07-de-stille-kade/');
  assert.match(mails.at(-1).html, /Inloggen/);

  // Een link werkt maar één keer.
  assert.equal((await post('/api/inloggen/bevestig', { token })).status, 400);

  const ik = await (await fetch(basis + '/api/ik', { headers: { Cookie: cookie } })).json();
  assert.equal(ik.ingelogd, true);
  assert.equal(ik.email, 'lezer@voorbeeld.nl');
  assert.deepEqual(ik.preorders, []);

  const voorMails = mails.length;
  const p = await post('/api/preorders', { nummer: 7 }, { cookie });
  assert.equal(p.status, 201);
  assert.equal((await p.json()).teller, 413);
  assert.equal(mails.length, voorMails + 1);
  assert.equal(mails.at(-1).aan, 'lezer@voorbeeld.nl');
  assert.match(mails.at(-1).onderwerp, /reservering van De stille kade/);
  const dubbel = await post('/api/preorders', { nummer: 7 }, { cookie });
  assert.equal(mails.length, voorMails + 1, 'geen tweede mail bij een dubbele klik');
  assert.equal(dubbel.status, 200);
  assert.equal((await dubbel.json()).teller, 413);

  const ik2 = await (await fetch(basis + '/api/ik', { headers: { Cookie: cookie } })).json();
  assert.equal(ik2.preorders[0].titel, 'De stille kade');
  assert.equal(ik2.preorders[0].pad, '/reeks/07-de-stille-kade/');
  assert.ok('einddatum' in ik2.preorders[0], 'einddatum hoort in /api/ik');

  const weg = await post('/api/preorders', { nummer: 7 }, { cookie, method: 'DELETE' });
  assert.equal((await weg.json()).teller, 412);
  assert.equal(mails.length, voorMails + 2);
  assert.match(mails.at(-1).onderwerp, /geannuleerd/);
  await post('/api/preorders', { nummer: 7 }, { cookie, method: 'DELETE' });
  assert.equal(mails.length, voorMails + 2, 'geen mail als er niets te annuleren was');

  // Een mislukte bevestigingsmail laat de reservering staan.
  mailStuk = true;
  try {
    assert.equal((await post('/api/preorders', { nummer: 7 }, { cookie })).status, 201);
    assert.equal((await (await fetch(basis + '/api/ik', { headers: { Cookie: cookie } })).json()).preorders.length, 1);
    assert.equal((await post('/api/preorders', { nummer: 7 }, { cookie, method: 'DELETE' })).status, 200);
  } finally {
    mailStuk = false;
  }

  const uit = await post('/api/uitloggen', {}, { cookie });
  assert.match(uit.headers.get('set-cookie'), /Max-Age=0/);
  const na = await fetch(basis + '/api/ik', { headers: { Cookie: cookie } });
  assert.equal(na.status, 200);
  assert.deepEqual(await na.json(), { ingelogd: false });
});

test('account verwijderen wist gebruiker, sessie en reserveringen en laat de teller dalen', async () => {
  const { cookie } = await inloggen('weg@voorbeeld.nl');
  const voor = (await (await post('/api/preorders', { nummer: 7 }, { cookie })).json()).teller;
  const uit = await post('/api/account', {}, { cookie, method: 'DELETE' });
  assert.equal(uit.status, 200);
  assert.deepEqual(await uit.json(), { ok: true });
  assert.match(uit.headers.get('set-cookie'), /Max-Age=0/);
  const na = await fetch(basis + '/api/ik', { headers: { Cookie: cookie } });
  assert.deepEqual(await na.json(), { ingelogd: false });
  const tellers = await (await fetch(basis + '/api/tellers')).json();
  assert.equal(tellers[7], voor - 1);
});

test('account verwijderen vraagt inloggen en een Origin van de eigen site', async () => {
  assert.equal((await post('/api/account', {}, { method: 'DELETE' })).status, 401);
  const { cookie } = await inloggen('blijft@voorbeeld.nl');
  assert.equal((await post('/api/account', {}, { cookie, method: 'DELETE', origin: 'https://kwaadaardig.example' })).status, 403);
  const ik = await (await fetch(basis + '/api/ik', { headers: { Cookie: cookie } })).json();
  assert.equal(ik.ingelogd, true);
});

test('/api/ik geeft zonder cookie 200 met ingelogd:false', async () => {
  const r = await fetch(basis + '/api/ik');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ingelogd: false });
});

test('weigert pre-orders zonder inloggen, voor gesloten boeken en van andere sites', async () => {
  assert.equal((await post('/api/preorders', { nummer: 7 })).status, 401);
  const { cookie } = await inloggen('tweede@voorbeeld.nl');
  assert.equal((await post('/api/preorders', { nummer: 6 }, { cookie })).status, 409);
  assert.equal((await post('/api/preorders', { nummer: 5 }, { cookie })).status, 409);
  assert.equal((await post('/api/preorders', { nummer: 99 }, { cookie })).status, 404);
  assert.equal((await post('/api/preorders', { nummer: 7 }, { cookie, origin: 'https://kwaadaardig.example' })).status, 403);
});

test('een reservering annuleren kan ook na de einddatum', async () => {
  const { cookie } = await inloggen('annuleer@voorbeeld.nl');
  const g = db.gebruikerVoor('annuleer@voorbeeld.nl');
  db.preorderPlaatsen(g.id, 5);
  assert.equal((await post('/api/preorders', { nummer: 5 }, { cookie })).status, 409);
  const weg = await post('/api/preorders', { nummer: 5 }, { cookie, method: 'DELETE' });
  assert.equal(weg.status, 200);
  assert.deepEqual(await weg.json(), { nummer: 5, geplaatst: false, teller: 0 });
});

test('controleert e-mailadres, terugadres en aantal pogingen', async () => {
  assert.equal((await post('/api/inloggen', { email: 'geen-adres' })).status, 400);
  await post('/api/inloggen', { email: 'derde@voorbeeld.nl', terug: 'https://kwaadaardig.example/' });
  const token = /token=([\w-]+)/.exec(mails.at(-1).tekst)[1];
  const { terug } = await (await post('/api/inloggen/bevestig', { token })).json();
  assert.equal(terug, '/account/');

  let laatste;
  for (let i = 0; i < 4; i++) laatste = await post('/api/inloggen', { email: 'vierde@voorbeeld.nl' });
  assert.equal(laatste.status, 429);
});

test('stuurt beveiligingskoppen op elke reactie', async () => {
  const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
  const reacties = [
    await fetch(basis + '/'),
    await fetch(basis + '/api/tellers'),
    await fetch(basis + '/bestaat-niet/'),
    await fetch(basis + '/api/onbekend'),
    await post('/api/preorders', { nummer: 7 }),
  ];
  assert.deepEqual(reacties.map((r) => r.status), [200, 200, 404, 404, 401]);
  for (const r of reacties) {
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'same-origin');
    assert.equal(r.headers.get('content-security-policy'), csp);
    assert.equal(r.headers.get('strict-transport-security'), null);
  }
});

test('comprimeert tekstbestanden met brotli of gzip en bewaart ze op pad en mtime', async () => {
  const verwacht = Buffer.from(groteCss);

  const br = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'gzip, br' } });
  assert.equal(br.status, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.headers.vary, 'Accept-Encoding');
  assert.deepEqual(brotliDecompressSync(br.body), verwacht);

  const gz = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(gz.status, 200);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.deepEqual(gunzipSync(gz.body), verwacht);

  const zonder = await ruw('/groot.css');
  assert.equal(zonder.status, 200);
  assert.equal(zonder.headers['content-encoding'], undefined);
  assert.deepEqual(zonder.body, verwacht);
  assert.equal(zonder.headers.vary, 'Accept-Encoding');

  const klein = await ruw('/robots.txt', { headers: { 'Accept-Encoding': 'br, gzip' } });
  assert.equal(klein.headers['content-encoding'], undefined);
  assert.equal(klein.body.toString(), 'User-agent: *\n');
});

test('gebruikt ETag met inhoudscodering en beantwoordt If-None-Match met 304', async () => {
  const identiek = await ruw('/groot.css');
  const br = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'br' } });
  const gz = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.ok(identiek.headers.etag);
  assert.notEqual(br.headers.etag, identiek.headers.etag);
  assert.notEqual(gz.headers.etag, identiek.headers.etag);
  assert.notEqual(br.headers.etag, gz.headers.etag);

  const geen = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'br', 'If-None-Match': br.headers.etag } });
  assert.equal(geen.status, 304);
  assert.equal(geen.body.length, 0);
  assert.equal(geen.headers.etag, br.headers.etag);
  assert.equal(geen.headers.vary, 'Accept-Encoding');

  const ander = await ruw('/groot.css', { headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': br.headers.etag } });
  assert.equal(ander.status, 200);
  assert.ok(ander.body.length > 0);
});

test('geeft lettertypes een langdurige onveranderlijke cache', async () => {
  const letter = await fetch(basis + '/letter.woff2');
  assert.equal(letter.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const css = await fetch(basis + '/groot.css');
  assert.equal(css.headers.get('cache-control'), 'public, max-age=3600');
});

test('de remmer wist niet alles bij veel sleutels en laat verlopen pogingen weer toe', async () => {
  const remmer = maakRemmer(1, 60 * 60 * 1000);
  for (let i = 0; i <= 10000; i++) assert.equal(remmer(`ip-${i}`), true);
  // De limiet van een recente sleutel blijft staan; de oudste sleutel is verwijderd.
  assert.equal(remmer('ip-10000'), false);
  assert.equal(remmer('ip-0'), true);

  const kort = maakRemmer(1, 20);
  assert.equal(kort('a'), true);
  assert.equal(kort('a'), false);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(kort('a'), true);
});

test('contactformulier: één mail naar het contactadres, met de bezoeker als antwoordadres', async () => {
  const eerder = mails.length;
  const goed = { naam: 'Ada\nBcc: x@y.nl', email: 'ada@voorbeeld.nl', bericht: 'Klopt dit?\r\n<b>hoi</b>' };
  for (const fout of [{ email: 'geen' }, { email: 'a,x@kwaad.nl' }, { email: 'a@b.nl\nBcc: c@d.nl' }, { bericht: ' ' }, { bericht: 'x'.repeat(5001) }, { bericht: 7 }]) {
    assert.equal((await post('/api/contact', { ...goed, ...fout })).status, 400, JSON.stringify(fout).slice(0, 60));
  }
  assert.equal((await post('/api/contact', goed, { origin: 'https://elders.nl' })).status, 403);
  assert.equal((await post('/api/contact', { ...goed, website: 'x' })).status, 200);
  assert.equal(mails.length, eerder);

  assert.equal((await post('/api/contact', goed)).status, 200);
  assert.equal(mails.length, eerder + 1);
  const m = mails.at(-1);
  assert.equal(m.aan, 'pieter@regoort.me');
  assert.equal(m.antwoordAan, 'ada@voorbeeld.nl');
  assert.equal(m.html, undefined);
  assert.equal(m.tekst, 'Van: Ada Bcc: x@y.nl <ada@voorbeeld.nl>\n\nKlopt dit?\n<b>hoi</b>\n');

  mailStuk = true;
  const stuk = await post('/api/contact', goed);
  mailStuk = false;
  assert.equal(stuk.status, 503);
  assert.match((await stuk.json()).fout, /pieter@regoort\.me/);

  // Vijf per bezoeker per uur; twee zijn er al geteld.
  for (let i = 0; i < 3; i++) assert.equal((await post('/api/contact', goed)).status, 200);
  assert.equal((await post('/api/contact', goed)).status, 429);
});
