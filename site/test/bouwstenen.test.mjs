// Controles van het gegevensblok en de JSON-LD op de boekpagina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import nunjucks from 'nunjucks';
import { SITE_MAP } from './hulp.mjs';
import boekdata from '../src/reeks/boek.11tydata.mjs';

const omgeving = new nunjucks.Environment(new nunjucks.FileSystemLoader(join(SITE_MAP, 'src', '_includes')), { autoescape: false });
omgeving.addFilter('nr', (n) => '№ ' + String(n).padStart(2, '0'));
omgeving.addFilter('euro', (n) => '€\u00a0' + n);

const boek = (extra = {}) => ({
  nummer: 16, titel: 'Mei', auteur: 'Herman Gorter', jaar: 1889, status: 'binnenkort', kleur: 'reeks-07',
  prijs: 10, gegevens: {}, ...extra,
});

function gegevensblok(b) {
  return omgeving.renderString('{% import "bouwstenen.njk" as uv %}{{ uv.gegevens(b) }}', { b });
}

test('gegevens tonen Pagina\'s na Eerste druk als paginas bestaat', () => {
  const html = gegevensblok(boek({ paginas: 8 }));
  assert.match(html, /<dt>Eerste druk<\/dt><dd>1889<\/dd><\/div>\s*<div><dt>Pagina's<\/dt><dd>8<\/dd><\/div>/);
});

test('gegevens tonen geen Pagina\'s zonder paginas of in de korte weergave', () => {
  assert.ok(!gegevensblok(boek()).includes("Pagina's"));
  const kort = omgeving.renderString('{% import "bouwstenen.njk" as uv %}{{ uv.gegevens(b, true) }}', { b: boek({ paginas: 8 }) });
  assert.ok(!kort.includes("Pagina's"));
});

test('JSON-LD heeft numberOfPages alleen als paginas bestaat', () => {
  const met = JSON.parse(boekdata.eleventyComputed.jsonld({ b: boek({ paginas: 8 }), site: { url: 'https://uitvloed.nl' } }));
  assert.equal(met.numberOfPages, 8);
  const zonder = JSON.parse(boekdata.eleventyComputed.jsonld({ b: boek(), site: { url: 'https://uitvloed.nl' } }));
  assert.equal('numberOfPages' in zonder, false);
});
