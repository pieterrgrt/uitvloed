// uitvloed — reserveringen zichtbaar maken: kaarten markeren en de einddatum op de accountpagina.
// Pure functies, ook in Node te testen.
(function (global) {
  'use strict';

  // Zet data-gereserveerd en het label op elke kaart waarvan het nummer in de lijst staat.
  function markeerGereserveerd(wortel, nummers) {
    var lijst = (nummers || []).map(String);
    Array.prototype.forEach.call(wortel.querySelectorAll('.uv-item[data-nummer]'), function (kaart) {
      var gereserveerd = lijst.indexOf(kaart.getAttribute('data-nummer')) !== -1;
      if (gereserveerd) kaart.setAttribute('data-gereserveerd', '');
      else kaart.removeAttribute('data-gereserveerd');
      var label = kaart.querySelector('[data-gereserveerd-label]');
      if (label) label.hidden = !gereserveerd;
    });
  }

  // De tekst achter de auteur op de accountpagina. Datums in Nederlandse tijd, als jjjj-mm-dd.
  function reserveerRegel(einddatum, vandaag) {
    if (!einddatum) return '';
    if (vandaag > einddatum) return ' · reserveren is gesloten';
    var d = new Date(einddatum + 'T12:00:00Z');
    var tekst = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    return ' · reserveren kan tot ' + tekst;
  }

  global.markeerGereserveerd = markeerGereserveerd;
  global.reserveerRegel = reserveerRegel;
})(typeof window !== 'undefined' ? window : globalThis);
