// Controleert de gebouwde site (_site/): links, titels, alt-teksten, labels, sitemap en og-beelden.
// De test bouwt niets zelf; draai eerst `npm run build` in site/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  SITE_MAP, UITVOER_MAP, decodeer, doelBestand, leesPaginas, pngMaat, regelVan,
} from './hulp.mjs';
import { boekPad } from '../reeks.mjs';
import { FONTS } from '../og.mjs';

const SITE_URL = 'https://uitvloed.nl';
const bouwOntbreekt = !existsSync(UITVOER_MAP) || !statSync(UITVOER_MAP).isDirectory();
const overslaan = bouwOntbreekt
  ? 'site/_site/ ontbreekt; draai eerst `npm run build` in site/.'
  : false;

const paginas = bouwOntbreekt ? [] : leesPaginas();
const perBestand = new Map(paginas.map((p) => [p.bestand, p]));

// Elke fout noemt het bestand onder _site/ en de regel waar het te herstellen is.
function controleerPagina(pagina) {
  const fouten = [];
  const meld = (regel, tekst) => fouten.push(`_site/${pagina.rel}:${regel}: ${tekst}`);

  if (!pagina.taal || pagina.taal.waarde !== 'nl') {
    meld(pagina.taal?.regel ?? 1, `lang op <html> is ${JSON.stringify(pagina.taal?.waarde ?? null)}, verwacht "nl"`);
  }

  if (!pagina.titel || !pagina.titel.waarde) {
    meld(pagina.titel?.regel ?? 1, '<title> ontbreekt of is leeg');
  } else if ([...pagina.titel.waarde].length >= 70) {
    meld(pagina.titel.regel, `<title> is ${[...pagina.titel.waarde].length} tekens; moet korter dan 70`);
  }

  if (pagina.h1.length !== 1) {
    meld(
      pagina.h1[1]?.regel ?? pagina.h1[0]?.regel ?? 1,
      `verwacht precies één <h1>, gevonden ${pagina.h1.length}`,
    );
  }

  if (!pagina.beschrijving || !pagina.beschrijving.waarde) {
    meld(pagina.beschrijving?.regel ?? 1, 'meta name="description" ontbreekt of is leeg');
  }

  if (pagina.canonical) {
    if (!pagina.canonical.waarde.startsWith(`${SITE_URL}/`)) {
      meld(pagina.canonical.regel, `canonical ${JSON.stringify(pagina.canonical.waarde)} begint niet met ${SITE_URL}/`);
    }
  } else if (!pagina.noindex) {
    meld(1, 'link rel="canonical" ontbreekt');
  }

  for (const img of pagina.imgs) {
    const alt = img.attrs.alt;
    if (!alt) {
      meld(img.regel, '<img> mist alt');
    } else if (alt.waarde.trim() === '') {
      const rol = img.attrs.role?.waarde.trim().toLowerCase();
      const verborgen = Object.hasOwn(img.attrs, 'aria-hidden');
      if (rol !== 'presentation' && !verborgen) {
        meld(img.regel, '<img> heeft lege alt zonder role="presentation" of aria-hidden');
      }
    }
  }

  const gezien = new Map();
  for (const id of pagina.ids) {
    if (gezien.has(id.waarde)) {
      meld(id.regel, `id="${id.waarde}" komt dubbel voor (eerder op regel ${gezien.get(id.waarde)})`);
    } else {
      gezien.set(id.waarde, id.regel);
    }
  }

  const labelVoor = new Set(pagina.labels.map((l) => l.voor));
  for (const input of pagina.inputs) {
    const type = (input.attrs.type?.waarde.trim() || 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
    const aria = input.attrs['aria-label']?.waarde.trim();
    const id = input.attrs.id?.waarde;
    if (aria) continue;
    if (id && labelVoor.has(id)) continue;
    meld(input.regel, `<input${id ? ` id="${id}"` : ''} (type="${type}") mist een <label for> of aria-label`);
  }

  const controleerAnker = (doelBestandPad, anker, regel, omschrijving) => {
    let naam;
    try {
      naam = decodeURIComponent(anker);
    } catch {
      naam = anker;
    }
    const doelPagina = perBestand.get(doelBestandPad);
    if (!doelPagina || !doelPagina.idSet.has(naam)) {
      meld(regel, `${omschrijving} verwijst naar ontbrekend anker #${anker}`);
    }
  };

  for (const [soort, verwijzingen] of [['href', pagina.hrefs], ['src', pagina.srcs]]) {
    for (const v of verwijzingen) {
      const waarde = v.waarde.trim();
      if (!waarde) continue;
      const hash = waarde.indexOf('#');
      const padZonderAnker = hash >= 0 ? waarde.slice(0, hash) : waarde;
      const anker = hash >= 0 ? waarde.slice(hash + 1) : '';

      if (padZonderAnker.startsWith('/') && !padZonderAnker.startsWith('//')) {
        const padZonderVraag = padZonderAnker.split('?')[0];
        const doel = doelBestand(UITVOER_MAP, padZonderVraag);
        if (!doel) {
          meld(v.regel, `${soort}="${waarde}" wijst naar ontbrekend bestand ${padZonderVraag}`);
          continue;
        }
        if (anker) controleerAnker(doel, anker, v.regel, `${soort}="${waarde}"`);
      } else if (waarde.startsWith('#')) {
        if (anker) controleerAnker(pagina.bestand, anker, v.regel, `${soort}="${waarde}"`);
      }
    }
  }

  return fouten;
}

function controleerSitemap() {
  const fouten = [];
  const bestand = join(UITVOER_MAP, 'sitemap.xml');
  if (!existsSync(bestand)) return ['_site/sitemap.xml:1: sitemap.xml ontbreekt'];

  const xml = readFileSync(bestand, 'utf8');
  const locs = [];
  for (const m of xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/g)) {
    locs.push({ waarde: decodeer(m[1].trim()), regel: regelVan(xml, m.index) });
  }

  const indexeerbaar = paginas.filter((p) => !p.noindex);
  const verwacht = new Map(indexeerbaar.map((p) => [`${SITE_URL}${p.url}`, p]));
  const gezien = new Map();

  for (const loc of locs) {
    if (gezien.has(loc.waarde)) {
      fouten.push(`_site/sitemap.xml:${loc.regel}: ${loc.waarde} staat dubbel (eerder op regel ${gezien.get(loc.waarde)})`);
    } else if (!verwacht.has(loc.waarde)) {
      fouten.push(`_site/sitemap.xml:${loc.regel}: ${loc.waarde} staat in de sitemap, maar is geen indexeerbare pagina (of bestaat niet)`);
    }
    gezien.set(loc.waarde, loc.regel);
  }
  for (const [url, pagina] of verwacht) {
    if (!gezien.has(url)) {
      fouten.push(`_site/sitemap.xml:1: ${url} (indexeerbare pagina _site/${pagina.rel}) ontbreekt in de sitemap`);
    }
  }
  return fouten;
}

function controleerBoeken() {
  const fouten = [];
  const boekenMap = join(SITE_MAP, 'boeken');
  const bestanden = readdirSync(boekenMap).filter((f) => f.endsWith('.json')).sort();
  const catalogus = perBestand.get(join(UITVOER_MAP, 'reeks', 'index.html'));

  for (const naam of bestanden) {
    let boek;
    try {
      boek = JSON.parse(readFileSync(join(boekenMap, naam), 'utf8'));
    } catch (fout) {
      fouten.push(`boeken/${naam}:1: kan boekbestand niet lezen: ${fout.message}`);
      continue;
    }
    let pad;
    try {
      pad = boekPad(boek);
    } catch {
      fouten.push(`boeken/${naam}:1: nummer of titel ontbreekt; boekpagina niet te bepalen`);
      continue;
    }
    if (!existsSync(join(UITVOER_MAP, pad, 'index.html'))) {
      fouten.push(`boeken/${naam}:1: boekpagina ${pad} ontbreekt in _site/`);
    }
    if (!catalogus) {
      fouten.push('_site/reeks/index.html:1: cataloguspagina /reeks/ ontbreekt');
    } else if (!catalogus.html.includes(`href="${pad}"`)) {
      fouten.push(`_site/reeks/index.html:1: boek ${pad} (boeken/${naam}) staat niet in de catalogus`);
    }
  }
  return fouten;
}

function controleerOg() {
  const fouten = [];
  const gemeten = new Map();

  for (const pagina of paginas) {
    if (!pagina.ogbeeld) continue;
    const meld = (regel, tekst) => fouten.push(`_site/${pagina.rel}:${regel}: ${tekst}`);
    const waarde = pagina.ogbeeld.waarde;
    if (!waarde.startsWith(`${SITE_URL}/og/`)) {
      meld(pagina.ogbeeld.regel, `og:image ${JSON.stringify(waarde)} staat niet onder ${SITE_URL}/og/`);
      continue;
    }
    const urlPad = waarde.slice(SITE_URL.length);
    const bestand = join(UITVOER_MAP, ...urlPad.split('/').filter(Boolean));
    if (!existsSync(bestand) || !statSync(bestand).isFile()) {
      meld(pagina.ogbeeld.regel, `og:image ${waarde} bestaat niet in _site/og/`);
      continue;
    }
    if (!gemeten.has(bestand)) {
      gemeten.set(bestand, pngMaat(readFileSync(bestand)));
    }
    const maat = gemeten.get(bestand);
    if (!maat) {
      meld(pagina.ogbeeld.regel, `og-afbeelding ${urlPad} is geen geldige PNG`);
    } else if (maat.breedte !== 1200 || maat.hoogte !== 630) {
      meld(pagina.ogbeeld.regel, `og-afbeelding ${urlPad} is ${maat.breedte}×${maat.hoogte}, verwacht 1200×630`);
    }
  }
  return fouten;
}

test('pagina-controles op de gebouwde site', { skip: overslaan }, async (t) => {
  for (const pagina of paginas) {
    await t.test(pagina.url, () => {
      const fouten = controleerPagina(pagina);
      assert.equal(fouten.length, 0, `\n${fouten.join('\n')}`);
    });
  }
});

test('sitemap, boeken en og-afbeeldingen van de gebouwde site', { skip: overslaan }, () => {
  const fouten = [
    ...controleerSitemap(),
    ...controleerBoeken(),
    ...controleerOg(),
  ];
  assert.equal(fouten.length, 0, `\n${fouten.join('\n')}`);
});

test('themapagina toont alleen de boeken van dat thema', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'verkennen', 'de-tachtigers', 'index.html'), 'utf8');
  assert.ok(html.includes('href="/reeks/11-de-kleine-johannes/"'));
  assert.ok(!html.includes('/reeks/12-eline-vere/'));
});

test('een boek zonder prijs toont geen bedrag en geen reserveerknop', { skip: overslaan }, () => {
  for (const pad of ['14-een-nagelaten-bekentenis', '16-mei']) {
    const html = readFileSync(join(UITVOER_MAP, 'reeks', pad, 'index.html'), 'utf8');
    assert.ok(html.includes('nog niet bekend'), pad);
    assert.ok(!html.includes('€') && !html.includes('data-preorder'), pad);
  }
});

test('een bedrag breekt niet af na €', { skip: overslaan }, () => {
  const fout = paginas.filter((p) => /€ \d/.test(p.html)).map((p) => p.rel);
  assert.deepEqual(fout, []);
});

test('de eerste boekpagina heeft alleen een volgende titel, de laatste alleen een vorige', { skip: overslaan }, () => {
  const eerste = readFileSync(join(UITVOER_MAP, 'reeks', '10-max-havelaar', 'index.html'), 'utf8');
  assert.ok(eerste.includes('aria-label="Andere boeken"'));
  assert.ok(eerste.includes('/reeks/11-de-kleine-johannes/'));
  assert.ok(!eerste.includes('uv-verder-vorige'));
  const laatste = readFileSync(join(UITVOER_MAP, 'reeks', '22-een-nest-menschen', 'index.html'), 'utf8');
  assert.ok(laatste.includes('aria-label="Andere boeken"'));
  assert.ok(laatste.includes('uv-verder-vorige'));
  assert.ok(!laatste.includes('uv-verder-volgende'));
});

test('een boek met een thema toont meer boeken, niet zichzelf', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'reeks', '11-de-kleine-johannes', 'index.html'), 'utf8');
  const meer = html.slice(html.indexOf('<section class="uv-meer"'));
  assert.ok(meer.includes('Meer in De Tachtigers'));
  assert.ok(meer.includes('/reeks/16-mei/') && meer.includes('/reeks/19-een-liefde/'));
  assert.ok(!meer.includes('/reeks/11-de-kleine-johannes/'));
});

test('de letters van de deelbeelden staan in site/', () => {
  // Buiten site/ zijn ze er bij de bouw op de server niet, en dan blijft de tekst in het beeld weg.
  for (const f of FONTS) assert.ok(f.startsWith(SITE_MAP) && existsSync(f), `${f} ontbreekt`);
});
