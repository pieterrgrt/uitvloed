// De boeken op de hoofdpagina, met de eerste zinnen van hun tekst. Het volledige stuk haalt openingen.js op.
import { readFileSync } from 'node:fs';
import { laadReeks } from '../../reeks.mjs';
import { openingPad } from '../../openingen.mjs';

const ZICHTBAAR = 560;

export default () => laadReeks().boeken.filter((b) => b.opening).reverse().map((b) => {
  const tekst = readFileSync(openingPad(b.nummer), 'utf8');
  return { ...b, letter: b.letter ?? b.titel[0], begin: tekst.slice(0, tekst.lastIndexOf('. ', ZICHTBAAR) + 1) };
});
