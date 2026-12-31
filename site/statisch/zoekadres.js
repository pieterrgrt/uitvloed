// uitvloed — het zoekadres van de catalogus: /reeks/?q=…&filter=…&sorteer=…&thema=…
// Pure functies zonder DOM, zodat ze ook in Node te testen zijn.
(function (global) {
  'use strict';

  var FILTERS = ['alles', 'pre-order', 'verschenen', 'binnenkort', 'uitverkocht'];
  var SORTEER = ['nummer', 'titel', 'auteur', 'jaar'];
  var PAD = '/reeks/';

  // Leest ?q=, ?filter=, ?sorteer= en ?thema= uit het adres.
  // Een onbekende of ontbrekende filter, sortering of thema telt als de standaard.
  function leesZoekadres(zoek, filters, themas) {
    var params = new URLSearchParams(zoek || '');
    var q = (params.get('q') || '').trim();
    var gekozen = params.get('filter') || 'alles';
    var bekend = filters === undefined ? FILTERS : filters;
    var filter = bekend.indexOf(gekozen) === -1 ? 'alles' : gekozen;
    var gekozenSorteer = params.get('sorteer') || 'nummer';
    var sorteer = SORTEER.indexOf(gekozenSorteer) === -1 ? 'nummer' : gekozenSorteer;
    var gekozenThema = params.get('thema') || 'alles';
    var bekendeThemas = ['alles'].concat(themas || []);
    var thema = bekendeThemas.indexOf(gekozenThema) === -1 ? 'alles' : gekozenThema;
    return { q: q, filter: filter, sorteer: sorteer, thema: thema };
  }

  // Schrijft het adres van /reeks/ met alleen de niet-lege en niet-standaard parameters.
  function schrijfZoekadres(staat) {
    var q = staat && staat.q ? String(staat.q).trim() : '';
    var filter = staat && staat.filter ? String(staat.filter) : 'alles';
    var sorteer = staat && staat.sorteer ? String(staat.sorteer) : 'nummer';
    var thema = staat && staat.thema ? String(staat.thema) : 'alles';
    var params = new URLSearchParams();
    if (q) params.set('q', q);
    if (filter && filter !== 'alles') params.set('filter', filter);
    if (sorteer && sorteer !== 'nummer') params.set('sorteer', sorteer);
    if (thema && thema !== 'alles') params.set('thema', thema);
    var query = params.toString();
    return PAD + (query ? '?' + query : '');
  }

  global.leesZoekadres = leesZoekadres;
  global.schrijfZoekadres = schrijfZoekadres;
})(typeof globalThis !== 'undefined' ? globalThis : this);
