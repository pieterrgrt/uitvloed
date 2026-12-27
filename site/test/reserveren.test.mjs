// De reserveerknoppen na de einddatum: zichtbaar op de einddatum, daarna verborgen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const STATISCH = fileURLToPath(new URL('../statisch/', import.meta.url));
const uitvloedBron = readFileSync(join(STATISCH, 'uitvloed.js'), 'utf8');

function dataSleutel(naam) {
  return naam.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function maakElement(attrs = {}, children = []) {
  const attributen = {};
  const dataset = {};
  for (const [naam, waarde] of Object.entries(attrs)) {
    attributen[naam] = String(waarde);
    if (naam.startsWith('data-')) dataset[dataSleutel(naam)] = String(waarde);
  }
  return {
    dataset,
    hidden: Object.hasOwn(attrs, 'hidden'),
    textContent: '',
    style: {},
    children,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(naam, waarde) {
      attributen[naam] = String(waarde);
      if (naam.startsWith('data-')) dataset[dataSleutel(naam)] = String(waarde);
    },
    getAttribute(naam) { return Object.hasOwn(attributen, naam) ? attributen[naam] : null; },
    addEventListener() {},
    querySelector(sel) { return zoekAlle(children, sel)[0] || null; },
    querySelectorAll(sel) { return zoekAlle(children, sel); },
  };
}

function zoekAlle(elms, sel) {
  const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
  if (!m) return [];
  const [, naam, waarde] = m;
  const uit = [];
  const loop = (lijst) => {
    for (const el of lijst) {
      const heeft = Object.hasOwn(el.dataset, dataSleutel(naam)) || el.getAttribute(naam) !== null;
      const past = waarde === undefined ? heeft : el.getAttribute(naam) === waarde;
      if (past) uit.push(el);
      loop(el.children || []);
    }
  };
  loop(elms);
  return uit;
}

function maakDom() {
  const knop = maakElement({ 'data-preorder': '7' });
  const uitleg = maakElement({ 'data-reserveren-uitleg': '' });
  const gesloten = maakElement({ 'data-gesloten': '', hidden: '' });
  const melding = maakElement({ 'data-melding': '7' });
  const annuleer = maakElement({ 'data-annuleer': '7' });   // al gereserveerd: annuleren staat open
  const notitie = maakElement({ 'data-notitie': '' });
  notitie.textContent = 'Nog 5 reserveringen tot je kunt bestellen.';
  const meter = maakElement(
    { 'data-teller': '7', 'data-doel': '5', 'data-einddatum': '2027-03-31' },
    [knop, uitleg, gesloten, annuleer, melding, notitie],
  );
  const homepageKnop = maakElement({ 'data-reserveer': '7', 'data-einddatum': '2027-03-31' });
  const homepageGesloten = maakElement({ 'data-gesloten': '7', hidden: '' });
  const leesMeer = maakElement({ href: '/reeks/07-de-stille-kade/' });
  const wortels = [meter, homepageKnop, homepageGesloten, leesMeer];
  const document = {
    querySelector(sel) { return zoekAlle(wortels, sel)[0] || null; },
    querySelectorAll(sel) { return zoekAlle(wortels, sel); },
  };
  return { document, knop, uitleg, gesloten, annuleer, notitie, homepageKnop, homepageGesloten, leesMeer };
}

function draai(iso) {
  const dom = maakDom();
  class VasteDatum extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(iso);
    }
    static now() { return new Date(iso).getTime(); }
  }
  vm.runInNewContext(uitvloedBron, {
    document: dom.document,
    location: { search: '', pathname: '/' },
    history: { replaceState() {} },
    fetch: () => Promise.reject(new Error('geen netwerk')),
    Date: VasteDatum,
  });
  return dom;
}

test('de reserveerknop is op de einddatum zichtbaar en een dag later niet', () => {
  const open = draai('2027-03-31T12:00:00Z');
  assert.equal(open.knop.hidden, false);
  assert.equal(open.uitleg.hidden, false);
  assert.equal(open.gesloten.hidden, true);
  assert.equal(open.homepageKnop.hidden, false);
  assert.equal(open.homepageGesloten.hidden, true);
  assert.equal(open.leesMeer.hidden, false);

  const dicht = draai('2027-04-01T12:00:00Z');
  assert.equal(dicht.knop.hidden, true);
  assert.equal(dicht.uitleg.hidden, true);
  assert.equal(dicht.gesloten.hidden, false);
  assert.equal(dicht.notitie.textContent, 'Reserveren is gesloten.');
  assert.equal(dicht.annuleer.hidden, false, 'annuleren moet blijven kunnen');
  assert.equal(dicht.homepageKnop.hidden, true);
  assert.equal(dicht.homepageGesloten.hidden, false);
  assert.equal(dicht.leesMeer.hidden, false, 'Lees meer blijft staan');
});

test('de einddatum eindigt om middernacht Nederlandse tijd', () => {
  const laatsteMinuut = draai('2027-03-31T21:59:00Z');   // 23:59 in Nederland (zomertijd)
  assert.equal(laatsteMinuut.knop.hidden, false);

  const naMiddernacht = draai('2027-03-31T22:00:00Z');    // 1 april 00:00 in Nederland
  assert.equal(naMiddernacht.knop.hidden, true);
});
