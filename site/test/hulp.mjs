// Leest de gebouwde site (_site/) en haalt per pagina de gegevens op die de bouwtest controleert.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_MAP = fileURLToPath(new URL('..', import.meta.url));
export const UITVOER_MAP = join(SITE_MAP, '_site');

export function decodeer(tekst) {
  return String(tekst).replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (m, naam) => {
    const k = naam.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'nbsp') return '\u00a0';
    if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16));
    return String.fromCodePoint(parseInt(k.slice(1), 10));
  });
}

function regelTeller(html) {
  const begin = [0];
  for (let i = 0; i < html.length; i++) {
    if (html.charCodeAt(i) === 10) begin.push(i + 1);
  }
  return (index) => {
    let lo = 0;
    let hi = begin.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (begin[mid] <= index) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

// Comments en de inhoud van script/style weghalen, met behoud van lengte en regeleinden,
// zodat reguliere expressies geen tags in code of commentaar aanzien voor HTML.
function maskeer(html) {
  return html.replace(/<!--[\s\S]*?-->|(<(script|style)\b(?:[^>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(<\/\2\s*>)/gi,
    (m, open, naam, inhoud, sluit) => {
      if (open === undefined) return m.replace(/[^\n]/g, ' ');
      return open + inhoud.replace(/[^\n]/g, ' ') + sluit;
    });
}

const TAG = /<(\/?)\s*([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function leesAttributen(tekst, begin, regel) {
  const attrs = {};
  for (const m of tekst.matchAll(ATTR)) {
    const naam = m[1].toLowerCase();
    const waarde = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[naam] = { waarde: decodeer(waarde), regel: regel(begin + m.index) };
  }
  return attrs;
}

function tekstUit(html) {
  return decodeer(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

export function urlVanHtml(relatief) {
  const pad = relatief.split(sep).join('/');
  if (pad === 'index.html') return '/';
  if (pad.endsWith('/index.html')) return '/' + pad.slice(0, -'index.html'.length);
  return '/' + pad;
}

export function vindHtml(map = UITVOER_MAP) {
  const uit = [];
  const loop = (dir) => {
    for (const naam of readdirSync(dir).sort()) {
      const pad = join(dir, naam);
      if (statSync(pad).isDirectory()) loop(pad);
      else if (naam.endsWith('.html')) uit.push(pad);
    }
  };
  loop(map);
  return uit;
}

export function leesPagina(bestand, html, uitvoerMap = UITVOER_MAP) {
  const schoon = maskeer(html);
  const regel = regelTeller(html);
  const rel = relative(uitvoerMap, bestand).split(sep).join('/');

  const pagina = {
    bestand,
    rel,
    url: urlVanHtml(rel),
    html,
    taal: null,
    titel: null,
    beschrijving: null,
    canonical: null,
    ogbeeld: null,
    robots: null,
    h1: [],
    imgs: [],
    hrefs: [],
    srcs: [],
    ids: [],
    labels: [],
    inputs: [],
    idSet: new Set(),
    noindex: false,
  };

  for (const m of schoon.matchAll(TAG)) {
    if (m[1]) continue; // sluittag
    const naam = m[2].toLowerCase();
    const attrBegin = m.index + m[0].indexOf(m[2]) + m[2].length;
    const attrs = leesAttributen(m[3], attrBegin, regel);
    const tagRegel = regel(m.index);

    if (naam === 'html' && attrs.lang) pagina.taal = { waarde: attrs.lang.waarde.trim(), regel: attrs.lang.regel };
    if (naam === 'img') pagina.imgs.push({ attrs, regel: tagRegel });
    if (naam === 'input') pagina.inputs.push({ attrs, regel: tagRegel });
    if (naam === 'label' && attrs.for) pagina.labels.push({ voor: attrs.for.waarde, regel: attrs.for.regel });
    if (attrs.href) pagina.hrefs.push({ waarde: attrs.href.waarde, regel: attrs.href.regel });
    if (attrs.src) pagina.srcs.push({ waarde: attrs.src.waarde, regel: attrs.src.regel });
    if (attrs.id) pagina.ids.push({ waarde: attrs.id.waarde, regel: attrs.id.regel });

    if (naam === 'meta') {
      const soort = (attrs.name?.waarde ?? attrs.property?.waarde ?? '').trim().toLowerCase();
      const inhoud = attrs.content;
      if (soort === 'description' && inhoud) {
        pagina.beschrijving = { waarde: inhoud.waarde.trim(), regel: inhoud.regel };
      }
      if (soort === 'robots' && inhoud) {
        pagina.robots = { waarde: inhoud.waarde.trim(), regel: inhoud.regel };
        if (/\bnoindex\b/i.test(inhoud.waarde)) pagina.noindex = true;
      }
      if (soort === 'og:image' && inhoud) {
        pagina.ogbeeld = { waarde: inhoud.waarde.trim(), regel: inhoud.regel };
      }
    }
    if (naam === 'link' && attrs.rel) {
      const rels = attrs.rel.waarde.toLowerCase().split(/\s+/);
      if (rels.includes('canonical') && attrs.href) {
        pagina.canonical = { waarde: attrs.href.waarde.trim(), regel: attrs.href.regel };
      }
    }
  }

  const titel = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(schoon);
  if (titel) pagina.titel = { waarde: tekstUit(titel[1]), regel: regel(titel.index) };

  for (const m of schoon.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)) {
    pagina.h1.push({ waarde: tekstUit(m[1]), regel: regel(m.index) });
  }

  pagina.idSet = new Set(pagina.ids.map((id) => id.waarde));
  return pagina;
}

export function leesPaginas(uitvoerMap = UITVOER_MAP) {
  return vindHtml(uitvoerMap).map((bestand) => leesPagina(bestand, readFileSync(bestand, 'utf8'), uitvoerMap));
}

// Zoekt een lokaal URL-pad (/reeks/) op als bestand in _site/ (index.html voor mappen).
export function doelBestand(uitvoerMap, urlPad) {
  let pad;
  try {
    pad = decodeURIComponent(urlPad);
  } catch {
    pad = urlPad;
  }
  const schoon = pad.replace(/^\/+/, '');
  const basis = resolve(uitvoerMap, schoon);
  if (basis !== resolve(uitvoerMap) && !basis.startsWith(resolve(uitvoerMap) + sep)) return null;

  const isBestand = (f) => existsSync(f) && statSync(f).isFile();
  if (schoon === '') {
    const f = join(uitvoerMap, 'index.html');
    return isBestand(f) ? f : null;
  }
  if (pad.endsWith('/')) {
    const f = join(basis, 'index.html');
    return isBestand(f) ? f : null;
  }
  if (isBestand(basis)) return basis;
  if (existsSync(basis) && statSync(basis).isDirectory()) {
    const f = join(basis, 'index.html');
    return isBestand(f) ? f : null;
  }
  const f = join(basis, 'index.html');
  return isBestand(f) ? f : null;
}

// Leest breedte en hoogte uit de PNG-kop (IHDR); null als het bestand geen PNG is.
export function pngMaat(buffer) {
  const handtekening = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length < 24) return null;
  if (!handtekening.every((b, i) => buffer[i] === b)) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { breedte: buffer.readUInt32BE(16), hoogte: buffer.readUInt32BE(20) };
}

export function regelVan(tekst, index) {
  return regelTeller(tekst)(index);
}
