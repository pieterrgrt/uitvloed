// uitvloed — het zoekadres van de catalogus: /reeks/?q=…&filter=…
// Pure functies zonder DOM, zodat ze ook in Node te testen zijn.
(function (global) {
  'use strict';

  var FILTERS = ['alles', 'pre-order', 'verschenen', 'binnenkort', 'uitverkocht'];
  var PAD = '/reeks/';

  // Leest ?q= en ?filter= uit het adres. Een onbekende of ontbrekende filter telt als alles.
  function leesZoekadres(zoek, filters) {
    var params = new URLSearchParams(zoek || '');
    var q = (params.get('q') || '').trim();
    var gekozen = params.get('filter') || 'alles';
    var bekend = filters === undefined ? FILTERS : filters;
    var filter = bekend.indexOf(gekozen) === -1 ? 'alles' : gekozen;
    return { q: q, filter: filter };
  }

  // Schrijft het adres van /reeks/ met alleen de niet-lege parameters.
  function schrijfZoekadres(staat) {
    var q = staat && staat.q ? String(staat.q).trim() : '';
    var filter = staat && staat.filter ? String(staat.filter) : 'alles';
    var params = new URLSearchParams();
    if (q) params.set('q', q);
    if (filter && filter !== 'alles') params.set('filter', filter);
    var query = params.toString();
    return PAD + (query ? '?' + query : '');
  }

  global.leesZoekadres = leesZoekadres;
  global.schrijfZoekadres = schrijfZoekadres;
})(typeof globalThis !== 'undefined' ? globalThis : this);
