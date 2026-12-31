// Zoekadres van de catalogus: de pure functies en het gedrag van uitvloed.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

await import('../statisch/zoekadres.js');
const { leesZoekadres, schrijfZoekadres } = globalThis;

const STATISCH = fileURLToPath(new URL('../statisch/', import.meta.url));
const zoekadresBron = readFileSync(join(STATISCH, 'zoekadres.js'), 'utf8');
const uitvloedBron = readFileSync(join(STATISCH, 'uitvloed.js'), 'utf8');

const STANDAARD = { q: '', filter: 'alles', sorteer: 'nummer', thema: 'alles' };

test('leesZoekadres leest een leeg adres', () => {
  assert.deepEqual(leesZoekadres(''), STANDAARD);
});

test('leesZoekadres leest ?q=eva', () => {
  assert.deepEqual(leesZoekadres('?q=eva'), { ...STANDAARD, q: 'eva' });
});

test('leesZoekadres leest ?filter=binnenkort', () => {
  assert.deepEqual(leesZoekadres('?filter=binnenkort'), { ...STANDAARD, filter: 'binnenkort' });
});

test('leesZoekadres telt een onbekende filter als alles', () => {
  assert.deepEqual(leesZoekadres('?filter=bestaatniet'), STANDAARD);
});

test('leesZoekadres kent alleen de filters die er zijn', () => {
  assert.deepEqual(leesZoekadres('?filter=verschenen', ['alles', 'binnenkort']), STANDAARD);
});

test('leesZoekadres leest zoektekst en filter samen', () => {
  assert.deepEqual(leesZoekadres('?q=de+kleine+johannes&filter=binnenkort'), { ...STANDAARD, q: 'de kleine johannes', filter: 'binnenkort' });
});

test('leesZoekadres leest ?sorteer=auteur en ?thema=de-tachtigers', () => {
  assert.deepEqual(
    leesZoekadres('?sorteer=auteur&thema=de-tachtigers', undefined, ['de-tachtigers']),
    { ...STANDAARD, sorteer: 'auteur', thema: 'de-tachtigers' }
  );
});

test('leesZoekadres telt een onbekende sortering of thema als standaard', () => {
  assert.deepEqual(leesZoekadres('?sorteer=prijs'), STANDAARD);
  assert.deepEqual(leesZoekadres('?thema=bestaatniet', undefined, ['de-tachtigers']), STANDAARD);
});

test('leesZoekadres kent alleen de thema\'s die er zijn', () => {
  assert.deepEqual(leesZoekadres('?thema=de-tachtigers'), STANDAARD);
});

test('leesZoekadres leest q, filter, sortering en thema samen', () => {
  assert.deepEqual(
    leesZoekadres('?q=eva&filter=binnenkort&sorteer=jaar&thema=de-tachtigers', undefined, ['de-tachtigers']),
    { q: 'eva', filter: 'binnenkort', sorteer: 'jaar', thema: 'de-tachtigers' }
  );
});

test('schrijfZoekadres laat lege q, filter=alles, nummer en thema=alles weg', () => {
  assert.equal(schrijfZoekadres({ q: '', filter: 'alles' }), '/reeks/');
  assert.equal(schrijfZoekadres({ q: '   ', filter: 'alles' }), '/reeks/');
  assert.equal(schrijfZoekadres({ sorteer: 'nummer', thema: 'alles' }), '/reeks/');
});

test('schrijfZoekadres schrijft alleen wat er is', () => {
  assert.equal(schrijfZoekadres({ q: 'eva', filter: 'alles' }), '/reeks/?q=eva');
  assert.equal(schrijfZoekadres({ q: '', filter: 'binnenkort' }), '/reeks/?filter=binnenkort');
  assert.equal(schrijfZoekadres({ q: 'eva', filter: 'binnenkort' }), '/reeks/?q=eva&filter=binnenkort');
});

test('schrijfZoekadres schrijft sortering en thema', () => {
  assert.equal(schrijfZoekadres({ sorteer: 'titel' }), '/reeks/?sorteer=titel');
  assert.equal(schrijfZoekadres({ thema: 'de-tachtigers' }), '/reeks/?thema=de-tachtigers');
  assert.equal(schrijfZoekadres({ sorteer: 'auteur', thema: 'de-tachtigers' }), '/reeks/?sorteer=auteur&thema=de-tachtigers');
  assert.equal(
    schrijfZoekadres({ q: 'eva', filter: 'binnenkort', sorteer: 'jaar', thema: 'de-tachtigers' }),
    '/reeks/?q=eva&filter=binnenkort&sorteer=jaar&thema=de-tachtigers'
  );
});

// Kleine nep-DOM: alleen wat uitvloed.js voor de catalogus nodig heeft.
function maakElement({ dataset = {}, hidden = false, value = '', children = [] } = {}) {
  const attributen = {};
  const luisteraars = {};
  return {
    dataset,
    hidden,
    value,
    textContent: '',
    children,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(naam, waarde) { attributen[naam] = String(waarde); },
    getAttribute(naam) { return Object.hasOwn(attributen, naam) ? attributen[naam] : null; },
    addEventListener(soort, fn) { (luisteraars[soort] ||= []).push(fn); },
    vuur(soort) { for (const fn of luisteraars[soort] || []) fn(); },
    appendChild(el) {
      const plek = this.children.indexOf(el);
      if (plek !== -1) this.children.splice(plek, 1);
      this.children.push(el);
      return el;
    },
    querySelectorAll(sel) { return sel === '.uv-item' ? children : []; },
  };
}

const STANDAARD_BOEKEN = [
  { nummer: '13', titel: 'Eva', auteur: 'Bruggen', jaar: '1927', status: 'binnenkort', thema: 'de-tachtigers', zoek: 'eva carry van bruggen' },
  { nummer: '10', titel: 'Max Havelaar', auteur: 'Multatuli', jaar: '1860', status: 'binnenkort', thema: '', zoek: 'max havelaar multatuli' },
  { nummer: '12', titel: 'Eline Vere', auteur: 'Couperus', jaar: '1889', status: 'verschenen', thema: '', zoek: 'eline vere louis couperus' },
];

function maakPagina({ search = '', boeken = STANDAARD_BOEKEN, themas = ['de-tachtigers'] } = {}) {
  const items = boeken.map((d) => maakElement({ dataset: { ...d } }));
  const catalogus = maakElement({ dataset: { themas: themas.join(' ') }, children: items });
  const zoekveld = maakElement({ hidden: true });
  const zoekmelding = maakElement({ hidden: true });
  const zoekveldWrap = maakElement({ hidden: true });
  const sorteer = maakElement({ value: 'nummer', dataset: { sorteer: '' } });
  const filters = ['alles', 'binnenkort', 'verschenen'].map((naam) => maakElement({ dataset: { filter: naam } }));
  const themaKnoppen = ['alles', ...themas].map((naam) => maakElement({ dataset: { thema: naam } }));
  const enkel = {
    '#catalogus': catalogus,
    '#catalogus-zoek': zoekveld,
    '[data-zoekmelding]': zoekmelding,
    '[data-sorteer]': sorteer,
  };
  const meervoud = {
    '[data-zoekveld]': [zoekveldWrap],
    '[data-filter]': filters,
    '.uv-chips [data-thema]': themaKnoppen,
  };
  const document = {
    querySelector(sel) { return enkel[sel] || null; },
    querySelectorAll(sel) { return meervoud[sel] || []; },
  };
  const history = {
    oproepen: [],
    replaceState(_, __, url) { this.oproepen.push(url); },
    pushState() { throw new Error('pushState mag niet'); },
  };
  const context = {
    document,
    location: { search, pathname: '/reeks/' },
    history,
    fetch: () => Promise.reject(new Error('geen netwerk')),
    URLSearchParams,
  };
  vm.runInNewContext(zoekadresBron, context);
  vm.runInNewContext(uitvloedBron, context);
  return { items, catalogus, zoekveld, zoekmelding, filters, themaKnoppen, sorteer, history };
}

const volgorde = (catalogus) => catalogus.children.map((el) => el.dataset.nummer);

test('/reeks/?q=eva vult het zoekveld en toont alleen overeenkomende boeken', () => {
  const { items, zoekveld, zoekmelding, history } = maakPagina({ search: '?q=eva' });
  assert.equal(zoekveld.value, 'eva');
  assert.deepEqual(items.map((el) => !el.hidden), [true, false, false]);
  assert.equal(zoekmelding.textContent, '1 boek');
  assert.deepEqual(history.oproepen, []);
});

test('/reeks/?filter=binnenkort kiest die knop en filtert de lijst', () => {
  const { items, filters } = maakPagina({ search: '?filter=binnenkort' });
  assert.deepEqual(items.map((el) => !el.hidden), [true, true, false]);
  assert.deepEqual(filters.map((k) => k.getAttribute('aria-pressed')), ['false', 'true', 'false']);
});

test('/reeks/?filter=bestaatniet toont alles', () => {
  const { items, filters } = maakPagina({ search: '?filter=bestaatniet' });
  assert.deepEqual(items.map((el) => !el.hidden), [true, true, true]);
  assert.deepEqual(filters.map((k) => k.getAttribute('aria-pressed')), ['true', 'false', 'false']);
});

test('zoeken en filteren schrijven het adres zonder te herladen', () => {
  const { zoekveld, filters, history } = maakPagina();
  const binnenkort = filters.find((k) => k.dataset.filter === 'binnenkort');
  const alles = filters.find((k) => k.dataset.filter === 'alles');

  binnenkort.vuur('click');
  assert.deepEqual(history.oproepen, ['/reeks/?filter=binnenkort']);

  zoekveld.value = 'max';
  zoekveld.vuur('input');
  assert.deepEqual(history.oproepen, ['/reeks/?filter=binnenkort', '/reeks/?q=max&filter=binnenkort']);

  alles.vuur('click');
  assert.equal(zoekveld.value, '');
  assert.deepEqual(history.oproepen, ['/reeks/?filter=binnenkort', '/reeks/?q=max&filter=binnenkort', '/reeks/']);
});

test('/reeks/?sorteer=jaar toont de boeken op jaar van eerste druk', () => {
  const { catalogus, sorteer, history } = maakPagina({ search: '?sorteer=jaar' });
  assert.equal(sorteer.value, 'jaar');
  assert.deepEqual(volgorde(catalogus), ['10', '12', '13']);
  assert.equal(catalogus.children[0].dataset.titel, 'Max Havelaar');
  assert.deepEqual(history.oproepen, []);
});

test('sorteren op titel en auteur gaat met Nederlands vergelijken', () => {
  const opTitel = maakPagina({ search: '?sorteer=titel' });
  assert.deepEqual(volgorde(opTitel.catalogus), ['12', '13', '10']);
  const opAuteur = maakPagina({ search: '?sorteer=auteur' });
  assert.deepEqual(volgorde(opAuteur.catalogus), ['13', '12', '10']);
});

test('bij gelijke waarden blijft de volgorde op nummer', () => {
  const boeken = [
    { nummer: '4', titel: 'Twee', auteur: 'B', jaar: '1900', status: 'binnenkort', thema: '', zoek: 'twee b' },
    { nummer: '2', titel: 'Een', auteur: 'A', jaar: '1900', status: 'binnenkort', thema: '', zoek: 'een a' },
    { nummer: '3', titel: 'Drie', auteur: 'A', jaar: '1900', status: 'binnenkort', thema: '', zoek: 'drie a' },
  ];
  const { catalogus } = maakPagina({ search: '?sorteer=jaar', boeken });
  assert.deepEqual(volgorde(catalogus), ['4', '2', '3']);
});

test('/reeks/?thema=de-tachtigers&filter=binnenkort combineert', () => {
  const { items, filters, themaKnoppen } = maakPagina({ search: '?thema=de-tachtigers&filter=binnenkort' });
  assert.deepEqual(items.map((el) => !el.hidden), [true, false, false]);
  assert.deepEqual(filters.map((k) => k.getAttribute('aria-pressed')), ['false', 'true', 'false']);
  assert.deepEqual(themaKnoppen.map((k) => k.getAttribute('aria-pressed')), ['false', 'true']);
});

test('een onbekende sortering of thema geeft de gewone lijst', () => {
  const { catalogus, items, sorteer, themaKnoppen } = maakPagina({ search: '?sorteer=bestaatniet&thema=bestaatniet' });
  assert.equal(sorteer.value, 'nummer');
  assert.deepEqual(volgorde(catalogus), ['13', '10', '12']);
  assert.deepEqual(items.map((el) => !el.hidden), [true, true, true]);
  assert.deepEqual(themaKnoppen.map((k) => k.getAttribute('aria-pressed')), ['true', 'false']);
});

test('sorteren en thema kiezen schrijven het adres zonder te herladen', () => {
  const { themaKnoppen, sorteer, history } = maakPagina();
  const tachtigers = themaKnoppen.find((k) => k.dataset.thema === 'de-tachtigers');
  const alles = themaKnoppen.find((k) => k.dataset.thema === 'alles');

  tachtigers.vuur('click');
  assert.deepEqual(history.oproepen, ['/reeks/?thema=de-tachtigers']);

  sorteer.value = 'auteur';
  sorteer.vuur('change');
  assert.deepEqual(history.oproepen, ['/reeks/?thema=de-tachtigers', '/reeks/?sorteer=auteur&thema=de-tachtigers']);

  alles.vuur('click');
  assert.deepEqual(history.oproepen, ['/reeks/?thema=de-tachtigers', '/reeks/?sorteer=auteur&thema=de-tachtigers', '/reeks/?sorteer=auteur']);
});
