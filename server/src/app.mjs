// De server van uitvloed: levert de gebouwde site en de API voor inloggen en pre-orders.
import { createHash, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, gzip as gzipCompress } from 'node:zlib';
import { annuleringsmail, contactmail, inlogmail, reserveringsmail } from './mail.mjs';
import { boekPad, reserverenOpen } from '../../site/reeks.mjs';

const LINK_GELDIG_MS = 15 * 60 * 1000;
const SESSIE_GELDIG_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY = 4 * 1024;
const MAX_BODY_CONTACT = 32 * 1024;
const MAX_NAAM = 100;
const MAX_BERICHT = 5000;
const COOKIE = 'uv_sessie';
const CONTACTADRES = 'pieter@regoort.me';   // hetzelfde als in site/src/impressum.njk
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
// Tekens die in een mailkop iets betekenen: met een komma zou het antwoord ook naar een tweede adres gaan.
const KOPTEKENS = /[,;:<>()[\]"\\]/;
const MIN_COMPRESSIE_BYTEN = 1024;
const COMPRIMEER_EXTENSIES = new Set(['.html', '.css', '.js', '.json', '.svg', '.xml', '.txt']);
const BEVEILIGINGSKOPPEN = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
const brotli = promisify(brotliCompress);
const gzip = promisify(gzipCompress);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const hash = (s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');

class Fout extends Error {
  constructor(status, melding) { super(melding); this.status = status; }
}

// Eenvoudige teller per sleutel (IP of e-mailadres) om misbruik van het inlogformulier te beperken.
export function maakRemmer(max, vensterMs) {
  const pogingen = new Map();
  return (sleutel) => {
    const nu = Date.now();
    const lijst = (pogingen.get(sleutel) ?? []).filter((t) => nu - t < vensterMs);
    if (lijst.length >= max) return false;
    lijst.push(nu);
    pogingen.delete(sleutel);
    pogingen.set(sleutel, lijst);
    if (pogingen.size > 10000) {
      for (const [k, tijden] of pogingen) {
        if (tijden.every((t) => nu - t >= vensterMs)) pogingen.delete(k);
      }
      while (pogingen.size > 10000) pogingen.delete(pogingen.keys().next().value);
    }
    return true;
  };
}

function kiesCodering(header) {
  const waarden = new Map();
  for (const deel of String(header ?? '').split(',')) {
    const [naam, ...rest] = deel.trim().toLowerCase().split(';');
    if (!naam) continue;
    let q = 1;
    for (const param of rest) {
      const [sleutel, waarde] = param.trim().split('=');
      if (sleutel === 'q') q = Number.parseFloat(waarde);
    }
    waarden.set(naam, Number.isFinite(q) ? q : 0);
  }
  const kwaliteit = (naam) => (waarden.has(naam) ? waarden.get(naam) : (waarden.get('*') ?? 0));
  if (kwaliteit('br') > 0) return 'br';
  if (kwaliteit('gzip') > 0) return 'gzip';
  return null;
}

function etagPast(header, etag) {
  if (!header) return false;
  return String(header).split(',').some((deel) => {
    const waarde = deel.trim();
    return waarde === '*' || waarde === etag || waarde.replace(/^W\//, '') === etag;
  });
}

function leesCookie(req, naam) {
  for (const deel of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = deel.trim().split('=');
    if (k === naam) return v.join('=');
  }
  return null;
}

async function leesJson(req, max = MAX_BODY) {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new Fout(415, 'Stuur JSON.');
  let body = '';
  req.setEncoding('utf8');   // anders breekt een letter die op de grens van twee blokken valt
  for await (const stuk of req) {
    body += stuk;
    if (body.length > max) throw new Fout(413, 'Verzoek te groot.');
  }
  try { return JSON.parse(body || '{}'); } catch { throw new Fout(400, 'Ongeldige JSON.'); }
}

function stuurJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

// Alleen een pad binnen de eigen site mag als terugadres dienen.
const veiligTerug = (t) => (typeof t === 'string' && /^\/(?!\/)[\w\-./]*$/.test(t) && !t.includes('..') ? t : '/account/');

export function maakApp({ db, mailer, boeken, basisUrl, siteMap, vertrouwProxy = false }) {
  const basis = new URL(basisUrl);
  const veilig = basis.protocol === 'https:';
  const perIp = maakRemmer(10, 15 * 60 * 1000);
  const perEmail = maakRemmer(3, 15 * 60 * 1000);
  // Het contactformulier: per bezoeker, en voor iedereen samen, zodat een bot de mailbox niet kan vullen.
  const contactPerIp = maakRemmer(5, 60 * 60 * 1000);
  const contactSamen = maakRemmer(20, 60 * 60 * 1000);
  const boekVan = new Map(boeken.map((b) => [b.nummer, b]));
  const compressie = new Map();

  // Achter nginx is het laatste adres in X-Forwarded-For het echte; eerdere kan de bezoeker zelf invullen.
  const ipVan = (req) =>
    (vertrouwProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim()) || req.socket.remoteAddress || '';

  const sessieCookie = (waarde, maxAge) =>
    `${COOKIE}=${waarde}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${veilig ? '; Secure' : ''}`;

  function gebruikerVan(req) {
    const t = leesCookie(req, COOKIE);
    return t ? db.sessieZoeken(hash(t)) : undefined;
  }
  function vereisGebruiker(req) {
    const g = gebruikerVan(req);
    if (!g) throw new Fout(401, 'Log eerst in.');
    return g;
  }
  function tellers() {
    const uitDb = db.tellers();
    return Object.fromEntries(boeken.filter((b) => b.status === 'pre-order')
      .map((b) => [b.nummer, (b.preorders ?? 0) + (uitDb[b.nummer] ?? 0)]));
  }

  // Een mislukte bevestigingsmail mag de reservering niet laten mislukken.
  async function stuurZacht(aan, mail) {
    try {
      await mailer.stuur({ aan, ...mail });
    } catch (e) {
      console.error('bevestigingsmail niet verstuurd:', e.message);
    }
  }

  const routes = {
    'GET /api/tellers': () => [200, tellers()],

    'GET /api/ik': (req) => {
      const g = gebruikerVan(req);
      if (!g) return [200, { ingelogd: false }];
      const preorders = db.preordersVan(g.id).map((p) => {
        const b = boekVan.get(p.boek);
        return { nummer: p.boek, titel: b?.titel ?? `№ ${p.boek}`, auteur: b?.auteur ?? '', pad: b ? boekPad(b) : '/reeks/', einddatum: b?.einddatum ?? null, geplaatst: p.geplaatst };
      });
      return [200, { ingelogd: true, email: g.email, preorders }];
    },

    'POST /api/inloggen': async (req) => {
      const { email, terug } = await leesJson(req);
      const adres = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!EMAIL.test(adres)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
      if (!perIp(ipVan(req)) || !perEmail(adres)) throw new Fout(429, 'Te veel pogingen. Probeer het over een kwartier opnieuw.');
      const t = token();
      db.linkOpslaan(hash(t), adres, veiligTerug(terug), Date.now() + LINK_GELDIG_MS);
      const link = new URL(`/account/?token=${t}`, basis).href;
      await mailer.stuur({ aan: adres, ...inlogmail(link) });
      return [200, { ok: true }];
    },

    'POST /api/inloggen/bevestig': async (req) => {
      const { token: t } = await leesJson(req);
      const link = typeof t === 'string' ? db.linkPakken(hash(t)) : undefined;
      if (!link || link.verloopt < Date.now()) throw new Fout(400, 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.');
      const g = db.gebruikerVoor(link.email);
      const sessie = token();
      db.sessieOpslaan(hash(sessie), g.id, Date.now() + SESSIE_GELDIG_MS);
      return [200, { email: g.email, terug: link.terug }, { 'Set-Cookie': sessieCookie(sessie, SESSIE_GELDIG_MS / 1000) }];
    },

    'POST /api/contact': async (req) => {
      const { naam, email, bericht, website } = await leesJson(req, MAX_BODY_CONTACT);
      if (website) return [200, { ok: true }];   // verborgen veld: alleen bots vullen het in
      const adres = typeof email === 'string' ? email.trim() : '';
      const tekst = typeof bericht === 'string' ? bericht.replace(/\r\n/g, '\n').trim() : '';
      if (!EMAIL.test(adres) || KOPTEKENS.test(adres)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
      if (!tekst || tekst.length > MAX_BERICHT) throw new Fout(400, `Schrijf een bericht van hooguit ${MAX_BERICHT} tekens.`);
      if (!contactPerIp(ipVan(req)) || !contactSamen('')) throw new Fout(429, `Er zijn nu te veel berichten verstuurd. Mail naar ${CONTACTADRES}.`);
      const wie = typeof naam === 'string' ? naam.replace(/\s+/g, ' ').trim().slice(0, MAX_NAAM) : '';
      try {
        await mailer.stuur({ aan: CONTACTADRES, ...contactmail({ naam: wie, email: adres, bericht: tekst }) });
      } catch (e) {
        console.error('contactformulier: mail niet verstuurd:', e.message);
        throw new Fout(503, `Je bericht is niet verstuurd. Probeer het later opnieuw of mail naar ${CONTACTADRES}.`);
      }
      return [200, { ok: true }];
    },

    'POST /api/uitloggen': (req) => {
      const t = leesCookie(req, COOKIE);
      if (t) db.sessieWissen(hash(t));
      return [200, { ok: true }, { 'Set-Cookie': sessieCookie('', 0) }];
    },

    'DELETE /api/account': (req) => {
      const g = vereisGebruiker(req);
      db.gebruikerWissen(g.id);
      return [200, { ok: true }, { 'Set-Cookie': sessieCookie('', 0) }];
    },

    'POST /api/preorders': async (req) => {
      const g = vereisGebruiker(req);
      const { nummer } = await leesJson(req);
      const b = boekVan.get(nummer);
      if (!b) throw new Fout(404, 'Dit boek bestaat niet.');
      if (!reserverenOpen(b)) throw new Fout(409, 'Dit boek is nu niet te reserveren.');
      const nieuw = db.preorderPlaatsen(g.id, nummer);
      if (nieuw) await stuurZacht(g.email, reserveringsmail({ titel: b.titel, auteur: b.auteur, nummer, einddatum: b.einddatum, url: new URL('/account/', basis).href }));
      return [nieuw ? 201 : 200, { nummer, geplaatst: true, teller: tellers()[nummer] }];
    },

    'DELETE /api/preorders': async (req) => {
      const g = vereisGebruiker(req);
      const { nummer } = await leesJson(req);
      const b = boekVan.get(nummer);
      if (!b || b.status !== 'pre-order') throw new Fout(409, 'Deze reservering kan hier niet meer worden geannuleerd. Mail ons, dan doen wij het.');
      if (db.preorderAnnuleren(g.id, nummer)) await stuurZacht(g.email, annuleringsmail({ titel: b.titel }));
      return [200, { nummer, geplaatst: false, teller: tellers()[nummer] }];
    },
  };

  async function api(req, res, pad) {
    // Wijzigende verzoeken moeten van de eigen site komen (tegen cross-site request forgery).
    if (req.method !== 'GET' && req.headers.origin !== basis.origin) throw new Fout(403, 'Verzoek van onbekende herkomst.');
    const route = routes[`${req.method} ${pad}`];
    if (!route) throw new Fout(404, 'Onbekend adres.');
    const [status, data, headers] = await route(req);
    stuurJson(res, status, data, headers);
  }

  async function bestand(req, res, pad) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Fout(405, 'Niet toegestaan.');
    let rel;
    try { rel = normalize(decodeURIComponent(pad)).replace(/^([/\\])+/, ''); } catch { throw new Fout(400, 'Ongeldig pad.'); }
    let doel = join(siteMap, rel);
    if (doel !== siteMap && !doel.startsWith(siteMap + sep)) throw new Fout(404, 'Niet gevonden.');
    let info = await stat(doel).catch(() => null);
    if (info?.isDirectory()) {
      if (!pad.endsWith('/')) { res.writeHead(301, { Location: pad + '/' }); return res.end(); }
      doel = join(doel, 'index.html');
      info = await stat(doel).catch(() => null);
    }
    if (!info?.isFile()) throw new Fout(404, 'Niet gevonden.');
    const extensie = extname(doel);
    const type = TYPES[extensie] ?? 'application/octet-stream';
    const codering = COMPRIMEER_EXTENSIES.has(extensie) && info.size > MIN_COMPRESSIE_BYTEN
      ? kiesCodering(req.headers['accept-encoding'])
      : null;
    const etag = `"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}${codering ? '-' + codering : ''}"`;
    const cache = type.startsWith('text/html')
      ? 'no-cache'
      : extensie === '.woff2' ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
    const koppen = { 'Content-Type': type, 'Cache-Control': cache, Vary: 'Accept-Encoding', ETag: etag };
    if (codering) koppen['Content-Encoding'] = codering;
    if (etagPast(req.headers['if-none-match'], etag)) {
      res.writeHead(304, koppen);
      return res.end();
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, koppen);
      return res.end();
    }
    let inhoud = await readFile(doel);
    if (codering) {
      let bewaard = compressie.get(doel);
      if (!bewaard || bewaard.mtimeMs !== info.mtimeMs || bewaard.size !== info.size) {
        bewaard = { mtimeMs: info.mtimeMs, size: info.size };
        compressie.set(doel, bewaard);
      }
      if (!bewaard[codering]) {
        bewaard[codering] = codering === 'br' ? await brotli(inhoud) : await gzip(inhoud);
      }
      inhoud = bewaard[codering];
    }
    res.writeHead(200, koppen);
    res.end(inhoud);
  }

  return async function verwerk(req, res) {
    for (const [naam, waarde] of Object.entries(BEVEILIGINGSKOPPEN)) res.setHeader(naam, waarde);
    const pad = new URL(req.url, basis).pathname;
    try {
      if (pad === '/api' || pad.startsWith('/api/')) await api(req, res, pad);
      else await bestand(req, res, pad);
    } catch (e) {
      const status = e instanceof Fout ? e.status : 500;
      if (status === 500) console.error(e);
      const melding = status === 500 ? 'Er ging iets mis. Probeer het later opnieuw.' : e.message;
      if (pad.startsWith('/api')) return stuurJson(res, status, { fout: melding });
      if (status === 404) {
        const html = await readFile(join(siteMap, '404.html')).catch(() => null);
        if (html) { res.writeHead(404, { 'Content-Type': TYPES['.html'] }); return res.end(html); }
      }
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(melding);
    }
  };
}
