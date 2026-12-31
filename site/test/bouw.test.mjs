// Controleert de gebouwde site (_site/): links, titels, alt-teksten, labels, sitemap en og-beelden.
// De test bouwt niets zelf; draai eerst `npm run build` in site/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  SITE_MAP, UITVOER_MAP, decodeer, doelBestand, leesPaginas, pngMaat, regelVan,
} from './hulp.mjs';
import { auteurPad, boekPad, laadReeks } from '../reeks.mjs';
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

// Gaat de XML na zoals een parser dat doet: tags sluiten in de juiste volgorde, geen losse < of &.
function xmlFouten(xml) {
  const fouten = [];
  const meld = (index, tekst) => fouten.push(`_site/feed.xml:${regelVan(xml, index)}: ${tekst}`);
  const controleerEntiteiten = (tekst, begin) => {
    for (const m of tekst.matchAll(/&/g)) {
      if (!/^&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/.test(tekst.slice(m.index))) {
        meld(begin + m.index, 'losse & (niet als entiteit ge-escaped)');
      }
    }
  };
  const stapel = [];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const eindTekst = lt === -1 ? xml.length : lt;
    controleerEntiteiten(xml.slice(i, eindTekst), i);
    if (lt === -1) break;
    const rest = xml.slice(lt, lt + 3);
    if (xml.startsWith('<!--', lt)) {
      const eind = xml.indexOf('-->', lt + 4);
      if (eind === -1) { meld(lt, 'commentaar is niet gesloten'); break; }
      i = eind + 3;
      continue;
    }
    if (rest === '<?x') {
      const eind = xml.indexOf('?>', lt);
      if (eind === -1) { meld(lt, 'verklaring is niet gesloten'); break; }
      i = eind + 2;
      continue;
    }
    const m = /^<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*"[^"]*")*)\s*(\/?)>/.exec(xml.slice(lt));
    if (!m) {
      meld(lt, 'losse < of ongeldige tag');
      i = lt + 1;
      continue;
    }
    controleerEntiteiten(m[0], lt);
    const [, sluit, naam, , leeg] = m;
    if (sluit) {
      const open = stapel.pop();
      if (open !== naam) meld(lt, `</${naam}> sluit <${open ?? 'niets'}>`);
    } else if (!leeg) {
      stapel.push(naam);
    }
    i = lt + m[0].length;
  }
  for (const naam of stapel) meld(0, `<${naam}> is niet gesloten`);
  return fouten;
}

test('Atom-feed is goed gevormde XML met een entry per boek', { skip: overslaan }, () => {
  const bestand = join(UITVOER_MAP, 'feed.xml');
  assert.ok(existsSync(bestand), '_site/feed.xml ontbreekt');
  const xml = readFileSync(bestand, 'utf8');
  const fouten = xmlFouten(xml);
  assert.equal(fouten.length, 0, `\n${fouten.join('\n')}`);
  assert.match(xml, /<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);

  const boeken = laadReeks().boeken;
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  assert.equal(entries.length, boeken.length, 'aantal entries wijkt af van het aantal boeken');

  boeken.forEach((boek, i) => {
    const entry = entries[i];
    const verwachteTitel = `№ ${String(boek.nummer).padStart(2, '0')} ${boek.titel} — ${boek.auteur}`;
    const titel = /<title>([\s\S]*?)<\/title>/.exec(entry)?.[1];
    assert.equal(decodeer(titel ?? ''), verwachteTitel);
    const id = decodeer(/<id>([\s\S]*?)<\/id>/.exec(entry)?.[1] ?? '');
    const link = decodeer(/<link\b[^>]*href="([^"]*)"/.exec(entry)?.[1] ?? '');
    assert.equal(link, `${SITE_URL}${boek.pad}`);
    assert.equal(id, link);
    assert.equal(decodeer(/<summary>([\s\S]*?)<\/summary>/.exec(entry)?.[1] ?? ''), boek.kort);
    const doel = doelBestand(UITVOER_MAP, link.slice(SITE_URL.length));
    assert.ok(doel, `entry-link ${link} bestaat niet in _site/`);
  });
});

test('elke pagina heeft de autodiscovery-link naar de Atom-feed', { skip: overslaan }, () => {
  const ontbreekt = paginas.filter((p) => ![...p.html.matchAll(/<link\b[^>]*>/gi)].some((m) =>
    /\brel="alternate"/.test(m[0]) && /type="application\/atom\+xml"/.test(m[0]) && /href="\/feed\.xml"/.test(m[0])))
    .map((p) => p.rel);
  assert.deepEqual(ontbreekt, []);
});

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

test('elke auteurspagina bestaat, staat in de sitemap, toont de juiste boeken en is gelinkt vanaf de boekpagina', { skip: overslaan }, () => {
  const sitemap = readFileSync(join(UITVOER_MAP, 'sitemap.xml'), 'utf8');
  for (const boek of laadReeks().boeken) {
    const pad = auteurPad(boek.auteur);
    const bestand = join(UITVOER_MAP, ...pad.split('/').filter(Boolean), 'index.html');
    assert.ok(existsSync(bestand), `${pad} ontbreekt in _site/`);
    const html = readFileSync(bestand, 'utf8');
    assert.ok(sitemap.includes(`<loc>${SITE_URL}${pad}</loc>`), `${pad} staat niet in de sitemap`);
    assert.ok(html.includes(`<h1 class="uv-pagetitle">${boek.auteur}</h1>`), `${pad} heeft niet de naam als kop`);
    const pagina = perBestand.get(bestand);
    assert.ok(pagina.beschrijving.waarde.includes(boek.auteur), `${pad} heeft niet de beschrijving met de naam`);
    for (const ander of laadReeks().boeken.filter((b) => b.auteur === boek.auteur)) {
      assert.ok(html.includes(`href="${ander.pad}"`), `${pad} mist boek ${ander.pad}`);
    }
    for (const ander of laadReeks().boeken.filter((b) => b.auteur !== boek.auteur)) {
      assert.ok(!html.includes(`href="${ander.pad}"`), `${pad} toont boek ${ander.pad} van een andere auteur`);
    }
    const boekHtml = readFileSync(join(UITVOER_MAP, ...boek.pad.split('/').filter(Boolean), 'index.html'), 'utf8');
    assert.ok(boekHtml.includes(`<p class="uv-author"><a href="${pad}">${boek.auteur}</a></p>`), `${boek.pad} linkt de auteur niet naar ${pad}`);
  }
});

test('de 404-pagina noemt de drie nieuwste boeken onder Wellicht zocht je dit', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, '404.html'), 'utf8');
  assert.ok(html.includes('Wellicht zocht je dit'));
  const nieuwste = laadReeks().boeken.slice(0, 3).map((b) => b.pad);
  for (const pad of nieuwste) assert.ok(html.includes(`href="${pad}"`), `404 mist ${pad}`);
  const items = [...html.matchAll(/<a class="uv-item" /g)];
  assert.equal(items.length, 3);
});

test('een boek zonder prijs toont geen bedrag en geen reserveerknop', { skip: overslaan }, () => {
  for (const pad of ['14-een-nagelaten-bekentenis', '16-mei']) {
    const html = readFileSync(join(UITVOER_MAP, 'reeks', pad, 'index.html'), 'utf8');
    assert.ok(html.includes('nog niet bekend'), pad);
    assert.ok(!html.includes('€') && !html.includes('data-preorder'), pad);
  }
});

test('algemene teksten en meta-omschrijvingen noemen geen vast bedrag of vaste drempel', { skip: overslaan }, () => {
  for (const url of ['/over/', '/reeks/']) {
    const pagina = paginas.find((p) => p.url === url);
    assert.ok(pagina, `${url} ontbreekt in _site/`);
    const tekst = decodeer(pagina.html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<[^>]*>/g, ' '));
    assert.ok(!tekst.includes('€'), `${url} noemt een bedrag`);
    assert.ok(!tekst.includes('500'), `${url} noemt de vaste drempel 500`);
  }
  for (const pagina of paginas) {
    const omschrijving = pagina.beschrijving?.waarde ?? '';
    assert.ok(!omschrijving.includes('€'), `${pagina.url}: meta-omschrijving noemt een bedrag`);
    assert.ok(!omschrijving.includes('500'), `${pagina.url}: meta-omschrijving noemt 500`);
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

test('een boek met een opening toont Begin van het boek, een boek zonder opening niet', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'reeks', '10-max-havelaar', 'index.html'), 'utf8');
  assert.ok(html.includes('Begin van het boek'));
  const begin = html.slice(html.indexOf('<section class="uv-begin"'));
  const eersteAlinea = readFileSync(join(SITE_MAP, 'statisch', 'openingen', '10.txt'), 'utf8')
    .split(/\r?\n\s*\r?\n/)[0].trim();
  const eersteP = /<div class="uv-begin-tekst"><p>([\s\S]*?)<\/p>/.exec(begin)?.[1];
  assert.equal(decodeer(eersteP ?? ''), eersteAlinea, 'eerste alinea staat niet op de boekpagina');
  assert.ok(begin.includes('Volgt de tekst van: vijfde druk, 1881'));

});

test('boeken 13–22 tonen Begin van het boek, maar staan niet op de hoofdpagina', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'reeks', '14-een-nagelaten-bekentenis', 'index.html'), 'utf8');
  assert.ok(html.includes('Begin van het boek'));
  const tekst = readFileSync(join(SITE_MAP, 'statisch', 'openingen', '14.txt'), 'utf8');
  assert.ok(html.includes(tekst.split(' ').slice(0, 5).join(' ')), 'eerste woorden staan niet op de boekpagina');

  const hoofd = readFileSync(join(UITVOER_MAP, 'index.html'), 'utf8');
  assert.ok(!hoofd.includes('data-boek="14"'));
  assert.deepEqual([...hoofd.matchAll(/class="uv-opening" data-boek="(\d+)"/g)].map((m) => m[1]).sort(), ['10', '11', '12']);
});

test('een boek met een thema toont meer boeken, niet zichzelf', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'reeks', '11-de-kleine-johannes', 'index.html'), 'utf8');
  const meer = html.slice(html.indexOf('<section class="uv-meer"'));
  assert.ok(meer.includes('Meer in De Tachtigers'));
  assert.ok(meer.includes('/reeks/16-mei/') && meer.includes('/reeks/19-een-liefde/'));
  assert.ok(!meer.includes('/reeks/11-de-kleine-johannes/'));
});

test('elk item op /reeks/ heeft data-zoek en het zoekveld heeft een label', { skip: overslaan }, () => {
  const bestand = join(UITVOER_MAP, 'reeks', 'index.html');
  const pagina = perBestand.get(bestand);
  assert.ok(pagina, '_site/reeks/index.html ontbreekt');
  const html = readFileSync(bestand, 'utf8');
  const items = [...html.matchAll(/<a\b[^>]*\bclass="[^"]*\buv-item\b[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.ok(items.length > 1, 'geen catalogusitems op /reeks/');
  for (const item of items) {
    const match = item.match(/\bdata-zoek="([^"]*)"/);
    assert.ok(match && match[1].trim(), `item zonder data-zoek: ${item}`);
  }
  const zoek = pagina.inputs.find((i) => i.attrs.type?.waarde === 'search');
  assert.ok(zoek, 'zoekveld ontbreekt op /reeks/');
  const id = zoek.attrs.id?.waarde;
  assert.ok(id && pagina.labels.some((l) => l.voor === id), 'zoekveld heeft geen <label for>');
});

test('elk item op /reeks/ heeft de sorteer- en thema-attributen', { skip: overslaan }, () => {
  const bestand = join(UITVOER_MAP, 'reeks', 'index.html');
  const pagina = perBestand.get(bestand);
  assert.ok(pagina, '_site/reeks/index.html ontbreekt');
  const html = readFileSync(bestand, 'utf8');
  const items = [...html.matchAll(/<a\b[^>]*\bclass="[^"]*\buv-item\b[^"]*"[^>]*>/g)].map((m) => m[0]);
  const attr = (tag, naam) => {
    const m = tag.match(new RegExp(`\\b${naam}="([^"]*)"`));
    return m ? decodeer(m[1]) : null;
  };
  const reeks = laadReeks();
  for (const boek of reeks.boeken) {
    const item = items.find((tag) => attr(tag, 'href') === boek.pad);
    assert.ok(item, `item voor ${boek.pad} ontbreekt`);
    assert.equal(attr(item, 'data-nummer'), String(boek.nummer));
    assert.equal(attr(item, 'data-titel'), boek.titel);
    assert.equal(attr(item, 'data-auteur'), boek.auteur.split(/\s+en\s+/)[0].trim().split(/\s+/).pop());
    assert.equal(attr(item, 'data-jaar'), String(boek.jaar));
    assert.notEqual(attr(item, 'data-thema'), null, `item voor ${boek.pad} mist data-thema`);
    assert.equal(attr(item, 'data-thema'), boek.thema ?? '');
  }
  const sara = reeks.boeken.find((b) => b.nummer === 17);
  assert.equal(attr(items.find((tag) => attr(tag, 'href') === sara.pad), 'data-auteur'), 'Wolff');

  const sorteer = /<label\b[^>]*for="catalogus-sorteer"[^>]*>Sorteren<\/label>/.exec(html);
  assert.ok(sorteer, 'label voor de sorteerkeuze ontbreekt');
  assert.ok(/<select\b[^>]*\bid="catalogus-sorteer"[^>]*>/.test(html), 'sorteerkeuze ontbreekt');
  for (const tekst of ['Op nummer', 'Op titel', 'Op auteur', 'Op jaar']) {
    assert.ok(html.includes(`>${tekst}</option>`), `optie ${tekst} ontbreekt`);
  }
  assert.ok(html.includes('aria-live="polite"'), 'melding is niet aria-live');

  const themasMetBoeken = reeks.themas.filter((t) => t.boeken.length > 0);
  assert.equal(html.includes('data-thema="alles"'), themasMetBoeken.length > 1,
    'themaknoppen horen er alleen te zijn bij minstens twee thema\'s met boeken');
});

test('de afdrukstijl verbergt knoppen binnen @media print', () => {
  const css = readFileSync(join(SITE_MAP, 'statisch', 'uitvloed.css'), 'utf8');
  const begin = css.indexOf('@media print');
  assert.ok(begin >= 0, 'uitvloed.css heeft geen @media print-blok');
  const blok = css.slice(begin);
  assert.match(blok, /\.uv-btn\b[^{}]*\{[^}]*display:\s*none/, '@media print verbergt .uv-btn niet');
});

test('/reeks/ laadt zoekadres.js vóór uitvloed.js', { skip: overslaan }, () => {
  const html = readFileSync(join(UITVOER_MAP, 'reeks', 'index.html'), 'utf8');
  const zoek = html.indexOf('<script src="/zoekadres.js" defer></script>');
  const uit = html.indexOf('<script src="/uitvloed.js" defer></script>');
  assert.ok(zoek !== -1, 'zoekadres.js wordt niet geladen');
  assert.ok(uit !== -1 && zoek < uit, 'zoekadres.js moet vóór uitvloed.js komen');
});

test('de letters van de deelbeelden staan in site/', () => {
  // Buiten site/ zijn ze er bij de bouw op de server niet, en dan blijft de tekst in het beeld weg.
  for (const f of FONTS) assert.ok(f.startsWith(SITE_MAP) && existsSync(f), `${f} ontbreekt`);
});
