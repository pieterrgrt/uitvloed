// Eleventy bouwt de site van uitvloed uit src/ naar _site/. Boeken staan in boeken/, één bestand per titel.
import { bouwOg } from './og.mjs';
export default function (config) {
  config.addPassthroughCopy({ statisch: '/' });
  config.addWatchTarget('boeken/');
  config.addWatchTarget('reeks.json');
  config.addWatchTarget('reeks.mjs');

  config.addGlobalData('slogan', 'Nederlandse klassiekers als pocket van € 10, gedrukt zodra 500 lezers een exemplaar hebben gereserveerd.');
  config.addGlobalData('bouwjaar', new Date().getFullYear());
  config.addGlobalData('site', { url: 'https://uitvloed.nl' });

  // Na de build de omslagbeelden voor de og-tags schrijven.
  config.on('eleventy.after', async ({ dir }) => {
    await bouwOg(dir.output);
  });

  // № 07
  config.addFilter('nr', (n) => '№ ' + String(n).padStart(2, '0'));
  config.addFilter('pct', (aantal, doel) => Math.min(100, Math.round((aantal / doel) * 100)));
  config.addFilter('nummer', (lijst, n) => lijst.find((b) => b.nummer === n));
  // Marieke Vondel → MV (eerste en laatste naamdeel)
  config.addFilter('initialen', (naam) => {
    const delen = String(naam).trim().split(/\s+/);
    return (delen[0][0] + (delen.length > 1 ? delen[delen.length - 1][0] : '')).toUpperCase();
  });
  // lengte van het langste woord: bepaalt hoe groot een titel kan zonder dat een woord buiten beeld valt
  config.addFilter('langstewoord', (tekst) => Math.max(...String(tekst).split(/\s+/).map((w) => w.length)));
  config.addFilter('woorden', (tekst) => String(tekst).split(/\s+/));

  return {
    dir: { input: 'src', includes: '_includes', data: '_data', output: '_site' },
    templateFormats: ['njk'],
    htmlTemplateEngine: 'njk',
  };
}
