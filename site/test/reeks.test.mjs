// Controles van laadReeks op thema's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agendaBestand, auteurSlug, laadReeks, reserverenOpen } from '../reeks.mjs';

const boek = (nummer, extra = {}) => ({ nummer, titel: `Boek ${nummer}`, auteur: 'A', jaar: 1900, kort: 'k', status: 'binnenkort', kleur: 'reeks-04', ...extra });

const open = { status: 'pre-order', prijs: 12.5, drempel: 200, einddatum: '2027-03-31' };

function metReeks(t, reeks, boeken) {
  const map = mkdtempSync(join(tmpdir(), 'reeks-'));
  t.after(() => rmSync(map, { recursive: true }));
  mkdirSync(join(map, 'boeken'));
  writeFileSync(join(map, 'reeks.json'), JSON.stringify(reeks));
  for (const b of boeken) writeFileSync(join(map, 'boeken', `${b.nummer}.json`), JSON.stringify(b));
  return () => laadReeks(map);
}

test('onbekend thema geeft een fout', (t) => {
  assert.throws(metReeks(t, { themas: [{ slug: 'een', titel: 'Een' }] }, [boek(1, { thema: 'twee' })]), /thema twee staat niet in reeks\.json/);
});

test('thema zonder slug geeft een fout', (t) => {
  assert.throws(metReeks(t, { themas: [{ titel: 'Een' }] }, [boek(1)]), /geen slug/);
});

test('het uitgelichte boek heeft een opening nodig', (t) => {
  assert.throws(metReeks(t, { uitgelicht: 1 }, [boek(1), boek(2, { opening: 'Er was' })]), /opening/);
});

test('een boek zonder prijs kan alleen binnenkort zijn', (t) => {
  assert.throws(metReeks(t, {}, [boek(1, { prijsbekend: false, status: 'pre-order' })]), /zonder prijs/);
  assert.equal(metReeks(t, {}, [boek(1, { prijsbekend: false })])().boeken.length, 1);
});

test('reserveren kan pas met prijs, drempel en einddatum', (t) => {
  for (const veld of ['prijs', 'drempel', 'einddatum']) {
    assert.throws(metReeks(t, {}, [boek(1, { ...open, [veld]: undefined })]), new RegExp(`pas met ${veld}\\.`));
  }
  const [b] = metReeks(t, { doel: 500 }, [boek(1, open)])().boeken;
  assert.deepEqual([b.prijs, b.drempel], [12.5, 200]);
});

test('zonder eigen prijs en drempel gelden die van de reeks', (t) => {
  const [b] = metReeks(t, { doel: 500 }, [boek(1)])().boeken;
  assert.deepEqual([b.prijs, b.drempel], [10, 500]);
});

test('onjuiste prijs, drempel of einddatum geeft een fout', (t) => {
  for (const fout of [{ prijs: '10' }, { prijs: 0 }, { drempel: 2.5 }, { einddatum: '31-03-2027' }, { einddatum: '2027-02-30' }]) {
    assert.throws(metReeks(t, {}, [boek(1, fout)]), /moet een/, JSON.stringify(fout));
  }
});

test('onjuist paginas geeft een fout', (t) => {
  for (const fout of [{ paginas: 7 }, { paginas: 'veel' }, { paginas: 0 }, { paginas: 12.5 }]) {
    assert.throws(metReeks(t, {}, [boek(1, fout)]), /moet een/, JSON.stringify(fout));
  }
  assert.equal(metReeks(t, {}, [boek(1, { paginas: 8 })])().boeken.length, 1);
});

test('reserveren kan tot en met de einddatum, Nederlandse tijd', () => {
  assert.equal(reserverenOpen(open, new Date('2027-03-31T21:59:00Z')), true);
  assert.equal(reserverenOpen(open, new Date('2027-03-31T22:01:00Z')), false);
  assert.equal(reserverenOpen({ ...open, status: 'binnenkort' }, new Date('2027-01-01T12:00:00Z')), false);
});

test('een thema bevat precies de boeken met dat thema', (t) => {
  const reeks = metReeks(t, { themas: [{ slug: 'een', titel: 'Een' }] }, [boek(1, { thema: 'een' }), boek(2), boek(3, { thema: 'een', ...open })])();
  assert.deepEqual(reeks.themas[0].boeken.map((b) => b.nummer), [3, 1]);
  assert.equal(reeks.themas[0].pad, '/verkennen/een/');
  assert.equal(reeks.inPreorder, 1);
});

test('auteurs krijgen een eigen slug en pagina met hun boeken op nummer', (t) => {
  const reeks = metReeks(t, {}, [
    boek(2, { auteur: 'August P. van Groeningen' }),
    boek(1, { auteur: 'Betje Wolff en Aagje Deken' }),
    boek(3, { auteur: 'August P. van Groeningen' }),
  ])();
  assert.equal(auteurSlug('August P. van Groeningen'), 'august-p-van-groeningen');
  assert.deepEqual(reeks.auteurs.map((a) => [a.slug, a.naam, a.pad, a.boeken.map((b) => b.nummer)]), [
    ['august-p-van-groeningen', 'August P. van Groeningen', '/reeks/auteur/august-p-van-groeningen/', [2, 3]],
    ['betje-wolff-en-aagje-deken', 'Betje Wolff en Aagje Deken', '/reeks/auteur/betje-wolff-en-aagje-deken/', [1]],
  ]);
  assert.equal(reeks.boeken.find((b) => b.nummer === 1).auteurPad, '/reeks/auteur/betje-wolff-en-aagje-deken/');
});

test('vorige en volgende volgen het nummer, ook over gaten heen', (t) => {
  const reeks = metReeks(t, {}, [boek(10), boek(12), boek(15)])();
  const opNummer = [...reeks.boeken].sort((a, b) => a.nummer - b.nummer);
  assert.equal(opNummer[0].vorige, null);
  assert.equal(opNummer[0].volgende.nummer, 12);
  assert.equal(opNummer[1].vorige.nummer, 10);
  assert.equal(opNummer[1].volgende.nummer, 15);
  assert.equal(opNummer[2].vorige.nummer, 12);
  assert.equal(opNummer[2].volgende, null);
});

test('een reeks van één boek heeft geen vorige en geen volgende', (t) => {
  const reeks = metReeks(t, {}, [boek(1)])();
  assert.equal(reeks.boeken[0].vorige, null);
  assert.equal(reeks.boeken[0].volgende, null);
});

test('meer toont eerst zelfde auteur en dan zelfde thema, hooguit drie, nooit het boek zelf', (t) => {
  const themas = [{ slug: 'een', titel: 'Een' }];
  const reeks = metReeks(t, { themas }, [
    boek(1, { auteur: 'A', thema: 'een' }),
    boek(2, { auteur: 'A', thema: 'een' }),
    boek(3, { auteur: 'B', thema: 'een' }),
    boek(4, { auteur: 'C', thema: 'een' }),
    boek(5, { auteur: 'D', thema: 'een' }),
    boek(6, { auteur: 'E' }),
  ])();
  const perNummer = new Map(reeks.boeken.map((b) => [b.nummer, b]));

  assert.deepEqual(perNummer.get(1).meer.map((b) => b.nummer), [2, 3, 4]);
  assert.ok(perNummer.get(1).meer.every((b) => b.nummer !== 1));
  assert.equal(perNummer.get(1).meerKop, 'Meer van A');

  assert.deepEqual(perNummer.get(3).meer.map((b) => b.nummer), [1, 2, 4]);
  assert.equal(perNummer.get(3).meerKop, 'Meer in Een');

  assert.deepEqual(perNummer.get(6).meer, []);
  assert.equal(perNummer.get(6).meerKop, null);
});

test('agendabestand: één hele dag op de einddatum, CRLF en vaste UID', () => {
  const tekst = agendaBestand({ ...boek(7, open), titel: 'De stille kade, of niet', pad: '/reeks/07-de-stille-kade/', slug: '07-de-stille-kade' }, new Date('2027-01-01T10:20:30Z'));
  assert.ok(tekst.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(tekst), 'elke regel eindigt op CRLF');
  const regels = tekst.split('\r\n');
  for (const r of ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//uitvloed//reeks//NL', 'BEGIN:VEVENT', 'UID:07-de-stille-kade-einddatum@uitvloed.nl',
    'DTSTAMP:20270101T102030Z', 'DTSTART;VALUE=DATE:20270331', 'DTEND;VALUE=DATE:20270401',
    'SUMMARY:Laatste dag om te reserveren: De stille kade\\, of niet', 'URL:https://uitvloed.nl/reeks/07-de-stille-kade/', 'END:VEVENT', 'END:VCALENDAR']) {
    assert.ok(regels.includes(r), `mist ${r}`);
  }
  assert.ok(regels.every((r) => Buffer.byteLength(r) <= 75));
  assert.equal(agendaBestand({ ...boek(7, { ...open, einddatum: '2027-12-31' }), pad: '/x/' }, new Date('2027-01-01T00:00:00Z')).includes('DTEND;VALUE=DATE:20280101'), true);
});

test('alleen te reserveren boeken met einddatum krijgen een agendapad', (t) => {
  const reeks = metReeks(t, {}, [
    boek(1, open), boek(2), boek(3, { ...open, einddatum: '2020-01-01' }), boek(4, { status: 'verschenen', einddatum: '2027-03-31' }),
  ])();
  assert.deepEqual(reeks.agenda.map((b) => b.nummer), [1]);
  assert.equal(reeks.agenda[0].agendaPad, '/reeks/01-boek-1/einddatum.ics');
  assert.equal(reeks.boeken.find((b) => b.nummer === 2).agendaPad, undefined);
});
