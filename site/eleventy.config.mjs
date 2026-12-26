// Eleventy bouwt de site van uitvloed uit src/ naar _site/. Boeken staan in boeken/, één bestand per titel.
import { bouwOg } from './og.mjs';
export default function (config) {
  config.addPassthroughCopy({ statisch: '/' });
  config.addWatchTarget('boeken/');
  config.addWatchTarget('reeks.json');
  config.addWatchTarget('reeks.mjs');

  config.addGlobalData('slogan', 'Nederlandse klassiekers als pocket van €\u00a010, gedrukt zodra 500 lezers een exemplaar hebben gereserveerd.');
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

  // № 07
  config.addFilter('nr', (n) => '№ ' + String(n).padStart(2, '0'));
  config.addFilter('pct', (aantal, doel) => Math.min(100, Math.round((aantal / doel) * 100)));
  config.addFilter('nummer', (lijst, n) => lijst.find((b) => b.nummer === n));
  return {
    dir: { input: 'src', includes: '_includes', data: '_data', output: '_site' },
    templateFormats: ['njk'],
    htmlTemplateEngine: 'njk',
  };
}
