// De openingen in statisch/openingen/ moeten gelijk zijn aan de boekteksten in boeken/<titel>/tekst.txt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TEKSTEN, maakOpening, maakOpeningen, openingPad } from '../openingen.mjs';

test('openingen volgen de boektekst', { skip: existsSync(TEKSTEN) ? false : 'boeken/ staat hier niet' }, () => {
  const openingen = maakOpeningen();
  assert.ok(openingen.length > 0);
  for (const { nummer, tekst } of openingen) {
    assert.equal(readFileSync(openingPad(nummer), 'utf8'), tekst + '\n', `№ ${nummer} loopt achter; draai \`node openingen.mjs\` in site/.`);
  }
});

test('een opening is lopende tekst tot een hele zin', () => {
  const tekst = 'Voorwerk.\n\n# Kop[1]\n\nEen _zin_ hier.[12]\n\n***\n\n## Onderkop\n\n> Een vers.\n\nNog een zin. Dit valt eraf.';
  assert.equal(maakOpening(tekst, 'Een _zin_', 40), 'Een zin hier. Een vers. Nog een zin.');
  assert.throws(() => maakOpening(tekst, 'Staat er niet'), /staat niet in de tekst/);
});
