import { leestijdIso } from '../../leestijd.mjs';

// Titel, beschrijving en gestructureerde gegevens (schema.org Book) van elke boekpagina, uit het gegevensbestand van het boek.
export default {
  eleventyComputed: {
    titel: ({ b }) => `${b.titel} — uitvloed`,
    beschrijving: ({ b }) => `${b.titel} door ${b.auteur} (${b.jaar}), № ${String(b.nummer).padStart(2, '0')} in de reeks van uitvloed. ${b.kort}`,
    ogbeeld: ({ b, site }) => `${site.url}/og/${b.nummer}.png`,
    // JSON-LD in de head; `<` ontsnappen zodat de inhoud niet uit het scriptblok kan breken
    jsonld: ({ b, site }) => JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Book',
      name: b.titel,
      author: { '@type': 'Person', name: b.auteur },
      inLanguage: 'nl',
      bookFormat: 'https://schema.org/Paperback',
      url: `${site.url}${b.pad}`,
      description: b.kort,
      isPartOf: { '@type': 'BookSeries', name: 'uitvloed' },
      position: b.nummer,
      ...(b.genre ? { genre: b.genre } : {}),
      ...(b.paginas ? { numberOfPages: b.paginas, timeRequired: leestijdIso(b.paginas) } : {}),
    }).replace(/</g, '\\u003c'),
  },
};
