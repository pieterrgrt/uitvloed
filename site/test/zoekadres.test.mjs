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

test('leesZoekadres leest een leeg adres', () => {
  assert.deepEqual(leesZoekadres(''), { q: '', filter: 'alles' });
});

test('leesZoekadres leest ?q=eva', () => {
  assert.deepEqual(leesZoekadres('?q=eva'), { q: 'eva', filter: 'alles' });
});

test('leesZoekadres leest ?filter=binnenkort', () => {
  assert.deepEqual(leesZoekadres('?filter=binnenkort'), { q: '', filter: 'binnenkort' });
});

test('leesZoekadres telt een onbekende filter als alles', () => {
  assert.deepEqual(leesZoekadres('?filter=bestaatniet'), { q: '', filter: 'alles' });
});

test('leesZoekadres kent alleen de filters die er zijn', () => {
  assert.deepEqual(leesZoekadres('?filter=verschenen', ['alles', 'binnenkort']), { q: '', filter: 'alles' });
});

test('leesZoekadres leest zoektekst en filter samen', () => {
  assert.deepEqual(leesZoekadres('?q=de+kleine+johannes&filter=binnenkort'), { q: 'de kleine johannes', filter: 'binnenkort' });
});

test('schrijfZoekadres laat lege q en filter=alles weg', () => {
  assert.equal(schrijfZoekadres({ q: '', filter: 'alles' }), '/reeks/');
  assert.equal(schrijfZoekadres({ q: '   ', filter: 'alles' }), '/reeks/');
});

test('schrijfZoekadres schrijft alleen wat er is', () => {
  assert.equal(schrijfZoekadres({ q: 'eva', filter: 'alles' }), '/reeks/?q=eva');
  assert.equal(schrijfZoekadres({ q: '', filter: 'binnenkort' }), '/reeks/?filter=binnenkort');
  assert.equal(schrijfZoekadres({ q: 'eva', filter: 'binnenkort' }), '/reeks/?q=eva&filter=binnenkort');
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
    querySelectorAll(sel) { return sel === '.uv-item' ? children : []; },
  };
}

function maakPagina({ search = '' } = {}) {
  const items = [
    { status: 'binnenkort', zoek: 'eva carry van bruggen' },
    { status: 'binnenkort', zoek: 'max havelaar multatuli' },
    { status: 'verschenen', zoek: 'eline vere louis couperus' },
  ].map((d) => maakElement({ dataset: { status: d.status, zoek: d.zoek } }));
  const catalogus = maakElement({ children: items });
  const zoekveld = maakElement({ hidden: true });
  const zoekmelding = maakElement({ hidden: true });
  const zoekveldWrap = maakElement({ hidden: true });
  const filters = ['alles', 'binnenkort', 'verschenen'].map((naam) => maakElement({ dataset: { filter: naam } }));
  const enkel = {
    '#catalogus': catalogus,
    '#catalogus-zoek': zoekveld,
    '[data-zoekmelding]': zoekmelding,
  };
  const meervoud = {
    '[data-zoekveld]': [zoekveldWrap],
    '[data-filter]': filters,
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
  return { items, zoekveld, zoekmelding, filters, history };
}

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
