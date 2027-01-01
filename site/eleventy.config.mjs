// Eleventy bouwt de site van uitvloed uit src/ naar _site/. Boeken staan in boeken/, één bestand per titel.
import { readFileSync } from 'node:fs';
import { bouwOg } from './og.mjs';
import { openingPad } from './openingen.mjs';
import { leestijd } from './leestijd.mjs';
import { agendaBestand } from './reeks.mjs';
export default function (config) {
  config.addPassthroughCopy({ statisch: '/' });
  config.addWatchTarget('boeken/');
  config.addWatchTarget('reeks.json');
  config.addWatchTarget('reeks.mjs');

  config.addGlobalData('slogan', 'Nederlandse klassiekers als pocket. Reserveren is gratis; bij genoeg reserveringen kun je bestellen. De prijs staat bij het boek.');
  config.addGlobalData('bouwjaar', new Date().getFullYear());
  config.addGlobalData('bouwdatum', new Date().toISOString());
  config.addGlobalData('site', { url: 'https://uitvloed.nl' });

  // De boeken met één status, voor de tellingen in het filter.
  config.addFilter('metStatus', (lijst, status) => lijst.filter((b) => b.status === status));

  // Na de build de omslagbeelden voor de og-tags schrijven.
  config.on('eleventy.after', async ({ dir }) => {
    await bouwOg(dir.output);
  });

  // Zoektekst voor het zoekveld op /reeks/: kleine letters, zonder accenten.
  config.addFilter('zoektekst', (tekst) => String(tekst ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());

  // Achternaam voor het sorteren op auteur: het laatste woord van de eerste auteur.
  config.addFilter('achternaam', (naam) => String(naam ?? '').split(/\s+en\s+/)[0].trim().split(/\s+/).pop());

  // № 07
  config.addFilter('nr', (n) => '№ ' + String(n).padStart(2, '0'));
  config.addFilter('pct', (aantal, doel) => Math.min(100, Math.round((aantal / doel) * 100)));
  // € 10 of € 12,50, met een harde spatie.
  config.addFilter('euro', (n) => '€\u00a0' + (Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')));
  // ongeveer 5,5 uur, uit het paginatal; zonder paginatal een lege tekst
  config.addFilter('leestijd', leestijd);
  // 31 maart 2027
  config.addFilter('datum', (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }));
  config.addFilter('agenda', (b, gemaakt) => agendaBestand(b, new Date(gemaakt)));
  config.addFilter('nummer', (lijst, n) => lijst.find((b) => b.nummer === n));

  // De eerste bladzijde van een boek, als alinea's gescheiden door een witregel.
  config.addFilter('openingalineas', (nummer) => readFileSync(openingPad(nummer), 'utf8')
    .split(/\r?\n\s*\r?\n/).map((r) => r.trim()).filter(Boolean));
  return {
    dir: { input: 'src', includes: '_includes', data: '_data', output: '_site' },
    templateFormats: ['njk'],
    htmlTemplateEngine: 'njk',
  };
}
