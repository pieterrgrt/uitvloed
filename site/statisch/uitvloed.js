// uitvloed — inloggen, pre-orders en live vraagmeters. De pagina's werken ook zonder dit script.
(function () {
  'use strict';
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  // Reserveren kan tot en met de einddatum, Nederlandse tijd (zoals de server).
  function datumInNederland() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
  }
  function isGesloten(einddatum) {
    return !!einddatum && datumInNederland() > einddatum;
  }

  function api(pad, methode, body) {
    return fetch(pad, {
      method: methode || 'GET',
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.fout || 'Er ging iets mis. Probeer het later opnieuw.'); e.status = r.status; throw e; }
        return d;
      });
    });
  }

  function melding(sleutel, tekst, fout) {
    var el = $('[data-melding="' + sleutel + '"]');
    if (!el) return;
    el.textContent = tekst || '';
    el.classList.toggle('is-fout', !!fout);
    if (sleutel === 'inloggen') $('#email').setAttribute('aria-invalid', String(!!fout));
  }

  var accountLink = $('[data-account]');
  var accountPad = accountLink ? accountLink.getAttribute('href') : '/account/';

  // Wie is er ingelogd? null = niet ingelogd, false = server niet bereikbaar.
  var ik = api('/api/ik')
    .then(function (g) { return g && g.ingelogd ? g : null; })
    .catch(function () { return false; });

  ik.then(function (g) {
    if (g && accountLink) accountLink.textContent = 'Mijn account';
    if (g && g.preorders && window.markeerGereserveerd) window.markeerGereserveerd(document, g.preorders.map(function (p) { return p.nummer; }));
  });

  // Vraagmeters bijwerken met het actuele aantal.
  function zetTeller(nummer, aantal) {
    $$('[data-teller="' + nummer + '"]').forEach(function (m) {
      var doel = Number(m.dataset.doel) || 500;
      var nog = Math.max(0, doel - aantal);
      $('[data-aantal]', m).textContent = aantal;
      $('[data-vulling]', m).style.width = Math.min(100, Math.round((aantal / doel) * 100)) + '%';
      $('[data-balk]', m).setAttribute('aria-valuenow', aantal);
      var notitie = $('[data-notitie]', m);
      if (notitie) {
        notitie.textContent = isGesloten(m.dataset.einddatum)
          ? 'Reserveren is gesloten.'
          : (nog ? 'Nog ' + nog + ' reserveringen tot je kunt bestellen.' : 'Genoeg reserveringen: je krijgt een mail om te bestellen.');
      }
    });
  }
  if ($('[data-teller]')) {
    api('/api/tellers').then(function (t) { Object.keys(t).forEach(function (n) { zetTeller(n, t[n]); }); }).catch(function () {});
  }

  // Na de einddatum: de reserveerknop weg en een melding tonen. Annuleren blijft staan.
  var einddatums = {};
  $$('[data-teller]').forEach(function (m) {
    if (m.dataset.teller) einddatums[m.dataset.teller] = m.dataset.einddatum;
    if (!isGesloten(m.dataset.einddatum)) return;
    var knop = $('[data-preorder]', m);
    if (knop) knop.hidden = true;
    var uitleg = $('[data-reserveren-uitleg]', m);
    if (uitleg) uitleg.hidden = true;
    var agenda = $('[data-agenda]', m);
    if (agenda) agenda.hidden = true;
    var gesloten = $('[data-gesloten]', m);
    if (gesloten) gesloten.hidden = false;
    var notitie = $('[data-notitie]', m);
    if (notitie) notitie.textContent = 'Reserveren is gesloten.';
  });
  // En de knop „Reserveer gratis” op de hoofdpagina; „Lees meer” blijft staan.
  $$('[data-reserveer]').forEach(function (knop) {
    if (!isGesloten(knop.dataset.einddatum)) return;
    knop.hidden = true;
    var gesloten = $('[data-gesloten="' + knop.dataset.reserveer + '"]');
    if (gesloten) gesloten.hidden = false;
  });

  // Reserveerknoppen op de boekpagina.
  function toonGeplaatst(nummer, geplaatst) {
    var knop = $('[data-preorder="' + nummer + '"]');
    var annuleer = $('[data-annuleer="' + nummer + '"]');
    if (!knop || !annuleer) return;
    knop.hidden = geplaatst || isGesloten(einddatums[nummer]);
    annuleer.hidden = !geplaatst;
    melding(nummer, geplaatst ? 'Je exemplaar is gereserveerd. Je vindt het terug onder Mijn account.' : '');
  }
  $$('[data-preorder]').forEach(function (knop) {
    var nummer = Number(knop.dataset.preorder);
    ik.then(function (g) {
      if (g && g.preorders.some(function (p) { return p.nummer === nummer; })) toonGeplaatst(nummer, true);
    });
    knop.addEventListener('click', function () {
      ik.then(function (g) {
        if (g === false) return melding(nummer, 'Reserveren lukt op dit moment niet. Probeer het later opnieuw.', true);
        if (!g) { location.href = accountPad + '?terug=' + encodeURIComponent(location.pathname); return; }
        knop.disabled = true;
        api('/api/preorders', 'POST', { nummer: nummer })
          .then(function (d) { zetTeller(nummer, d.teller); toonGeplaatst(nummer, true); })
          .catch(function (e) { melding(nummer, e.message, true); })
          .then(function () { knop.disabled = false; });
      });
    });
  });
  $$('[data-annuleer]').forEach(function (knop) {
    var nummer = Number(knop.dataset.annuleer);
    knop.addEventListener('click', function () {
      knop.disabled = true;
      api('/api/preorders', 'DELETE', { nummer: nummer })
        .then(function (d) { zetTeller(nummer, d.teller); toonGeplaatst(nummer, false); melding(nummer, 'Je reservering is geannuleerd.'); })
        .catch(function (e) { melding(nummer, e.message, true); })
        .then(function () { knop.disabled = false; });
    });
  });

  // Filter, thema, sortering en zoeken op de reekspagina.
  var catalogus = $('#catalogus');
  var zoekveld = $('#catalogus-zoek');
  var zoekmelding = $('[data-zoekmelding]');
  var sorteerKeuze = $('[data-sorteer]');
  var leegBlok = $('[data-leeg]');
  var actieveFilter = 'alles';
  var actieveThema = 'alles';
  var actieveSorteer = 'nummer';
  var catalogusItems = catalogus ? $$('.uv-item', catalogus) : [];
  var standaardVolgorde = catalogusItems.slice();

  function zonderAccenten(tekst) {
    return String(tekst || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function vergelijkItems(a, b) {
    if (actieveSorteer === 'jaar') return Number(a.dataset.jaar) - Number(b.dataset.jaar);
    var veld = actieveSorteer === 'titel' ? 'titel' : 'auteur';
    return String(a.dataset[veld] || '').localeCompare(String(b.dataset[veld] || ''), 'nl');
  }

  // Herordent de bestaande elementen in #catalogus; bij gelijke waarden blijft de volgorde van nummer.
  function sorteerCatalogus() {
    if (!catalogus) return;
    var volgorde = actieveSorteer === 'nummer'
      ? standaardVolgorde
      : catalogusItems.slice().sort(function (a, b) {
        return vergelijkItems(a, b) || (standaardVolgorde.indexOf(a) - standaardVolgorde.indexOf(b));
      });
    volgorde.forEach(function (el) { catalogus.appendChild(el); });
  }

  function toonCatalogus() {
    if (!catalogus) return;
    var ruw = zoekveld ? zoekveld.value.trim() : '';
    var zoek = zonderAccenten(ruw);
    var zichtbaar = 0;
    catalogusItems.forEach(function (el) {
      var statusPast = actieveFilter === 'alles' || el.dataset.status === actieveFilter ||
        (actieveFilter === 'verschenen' && el.dataset.status === 'uitverkocht');
      var themaPast = actieveThema === 'alles' || el.dataset.thema === actieveThema;
      var zoekPast = !zoek || zonderAccenten(el.dataset.zoek).indexOf(zoek) !== -1;
      el.hidden = !(statusPast && themaPast && zoekPast);
      if (!el.hidden) zichtbaar += 1;
    });
    if (leegBlok) leegBlok.hidden = zichtbaar !== 0;
    if (zoekmelding) {
      zoekmelding.textContent = zoek && zichtbaar === 0
        ? 'Geen boek gevonden voor \u2018' + ruw + '\u2019'
        : (zichtbaar === 1 ? '1 boek' : zichtbaar + ' boeken');
    }
  }

  function schrijfAdres() {
    history.replaceState(null, '', schrijfZoekadres({
      q: zoekveld ? zoekveld.value : '',
      filter: actieveFilter,
      sorteer: actieveSorteer,
      thema: actieveThema,
    }));
  }

  if (catalogus) {
    var filterKnoppen = $$('[data-filter]');
    var themaKnoppen = $$('.uv-chips [data-thema]');
    var themaSlugs = (catalogus.dataset.themas || '').split(/\s+/).filter(Boolean);
    var begin = leesZoekadres(
      location.search,
      filterKnoppen.map(function (k) { return k.dataset.filter; }),
      themaSlugs
    );
    actieveFilter = begin.filter;
    actieveThema = begin.thema;
    actieveSorteer = begin.sorteer;
    if (zoekveld) zoekveld.value = begin.q;
    if (sorteerKeuze) sorteerKeuze.value = actieveSorteer;
    $$('[data-zoekveld], [data-bediening]').forEach(function (el) { el.hidden = false; });
    if (zoekveld) zoekveld.hidden = false;
    if (zoekmelding) zoekmelding.hidden = false;
    filterKnoppen.forEach(function (knop) {
      knop.setAttribute('aria-pressed', String(knop.dataset.filter === actieveFilter));
      knop.addEventListener('click', function () {
        actieveFilter = knop.dataset.filter;
        if (actieveFilter === 'alles' && zoekveld) zoekveld.value = '';
        filterKnoppen.forEach(function (k) { k.setAttribute('aria-pressed', String(k === knop)); });
        toonCatalogus();
        schrijfAdres();
      });
    });
    themaKnoppen.forEach(function (knop) {
      knop.setAttribute('aria-pressed', String(knop.dataset.thema === actieveThema));
      knop.addEventListener('click', function () {
        actieveThema = knop.dataset.thema;
        themaKnoppen.forEach(function (k) { k.setAttribute('aria-pressed', String(k === knop)); });
        toonCatalogus();
        schrijfAdres();
      });
    });
    if (sorteerKeuze) {
      sorteerKeuze.addEventListener('change', function () {
        actieveSorteer = sorteerKeuze.value;
        sorteerCatalogus();
        toonCatalogus();
        schrijfAdres();
      });
    }
    if (leegBlok) {
      var wis = $('[data-wis]', leegBlok);
      if (wis) wis.addEventListener('click', function () {
        actieveFilter = 'alles';
        actieveThema = 'alles';
        if (zoekveld) zoekveld.value = '';
        filterKnoppen.forEach(function (k) { k.setAttribute('aria-pressed', String(k.dataset.filter === 'alles')); });
        themaKnoppen.forEach(function (k) { k.setAttribute('aria-pressed', String(k.dataset.thema === 'alles')); });
        toonCatalogus();
        schrijfAdres();
        var doel = zoekveld || filterKnoppen[0];
        if (doel) doel.focus();
      });
    }
    if (zoekveld) zoekveld.addEventListener('input', function () { toonCatalogus(); schrijfAdres(); });
    sorteerCatalogus();
    toonCatalogus();
  }

  // Woordmerk in de voettekst vloeit uit en wordt scherp zodra het in beeld komt.
  var merk = $('[data-uitvloei]');
  if (merk && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (e) {
      if (e[0].isIntersecting) { merk.classList.add('is-binnen'); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(merk);
  }

  // Contactformulier.
  var contact = $('#contactformulier');
  if (contact) {
    contact.hidden = false;
    contact.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = contact.elements;
      var fouten = [[v.email, 'Vul je e-mailadres in.'], [v.bericht, 'Schrijf een bericht.']].filter(function (f) { return !f[0].value.trim(); });
      [v.email, v.bericht].forEach(function (el) { el.removeAttribute('aria-invalid'); });
      if (fouten.length) {
        fouten[0][0].setAttribute('aria-invalid', 'true');
        fouten[0][0].focus();
        return melding('contact', fouten[0][1], true);
      }
      var knop = $('button[type="submit"]', contact);
      knop.disabled = true;
      melding('contact', '');
      api('/api/contact', 'POST', { naam: v.naam.value, email: v.email.value, bericht: v.bericht.value, website: v.website.value })
        .then(function () {
          contact.hidden = true;
          melding('contact', 'Je bericht is verstuurd. Het antwoord komt per mail.');
        })
        .catch(function (e) { melding('contact', e.status ? e.message : 'Geen verbinding. Je bericht is niet verstuurd.', true); })
        .then(function () { knop.disabled = false; });
    });
  }

  // Accountpagina.
  var account = $('.uv-account');
  if (!account) return;
  var params = new URLSearchParams(location.search);
  var terug = params.get('terug') || '';

  function toon(staat) {
    $$('[data-staat]', account).forEach(function (s) { s.hidden = s.dataset.staat !== staat; });
  }
  function toonIngelogd(g) {
    $$('[data-email]', account).forEach(function (el) { el.textContent = g.email; });
    var lijst = $('[data-lijst]', account);
    lijst.textContent = '';
    g.preorders.forEach(function (p) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.textContent = p.titel;
      a.href = p.pad || '/reeks/';
      var s = document.createElement('span');
      s.textContent = '№ ' + String(p.nummer).padStart(2, '0') + ' · ' + p.auteur + (window.reserveerRegel ? window.reserveerRegel(p.einddatum, datumInNederland()) : '');
      li.appendChild(a); li.appendChild(s); lijst.appendChild(li);
    });
    $('[data-leeg]', account).hidden = g.preorders.length > 0;
    if (accountLink) accountLink.textContent = 'Mijn account';
    toon('in');
  }

  var token = params.get('token');
  if (token) {
    history.replaceState(null, '', location.pathname);
    api('/api/inloggen/bevestig', 'POST', { token: token })
      .then(function (d) {
        if (d.terug && d.terug !== location.pathname) { location.replace(d.terug); return; }
        return api('/api/ik').then(function (g) {
          if (g && g.ingelogd) return toonIngelogd(g);
          toon('uit');
        });
      })
      .catch(function (e) { toon('uit'); melding('inloggen', e.message, true); });
  } else {
    ik.then(function (g) {
      if (g) return toonIngelogd(g);
      toon('uit');
      if (g === false) melding('inloggen', 'Inloggen lukt op dit moment niet. Probeer het later opnieuw.', true);
    });
  }

  $('#inlogformulier').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('#email').value.trim();
    if (!email) { $('#email').focus(); return melding('inloggen', 'Vul je e-mailadres in.', true); }
    var knop = $('button[type="submit"]', ev.target);
    knop.disabled = true;
    melding('inloggen', '');
    api('/api/inloggen', 'POST', { email: email, terug: terug })
      .then(function () {
        $$('[data-email]', account).forEach(function (el) { el.textContent = email; });
        toon('verstuurd');
      })
      .catch(function (e) { melding('inloggen', e.message, true); })
      .then(function () { knop.disabled = false; });
  });

  $('[data-uitloggen]', account).addEventListener('click', function () {
    api('/api/uitloggen', 'POST', {}).then(function () {
      if (accountLink) accountLink.textContent = 'Aanmelden';
      toon('uit');
      melding('inloggen', 'Je bent uitgelogd.');
    }).catch(function (e) { melding('inloggen', e.message, true); });
  });

  var vraag = $('[data-verwijder-vraag]', account);
  var openKnop = $('[data-verwijder-open]', account);
  var jaKnop = $('[data-verwijder-ja]', account);
  function verwijderVraag(open) {
    vraag.hidden = !open;
    openKnop.hidden = open;
    melding('verwijderen', '');
    (open ? jaKnop : openKnop).focus();
  }
  openKnop.addEventListener('click', function () { verwijderVraag(true); });
  $('[data-verwijder-nee]', account).addEventListener('click', function () { verwijderVraag(false); });
  jaKnop.addEventListener('click', function () {
    jaKnop.disabled = true;
    api('/api/account', 'DELETE', {}).then(function () {
      if (accountLink) accountLink.textContent = 'Aanmelden';
      verwijderVraag(false);
      toon('uit');
      melding('inloggen', 'Je account is verwijderd.');
    }).catch(function (e) { melding('verwijderen', e.message, true); })
      .then(function () { jaKnop.disabled = false; });
  });
})();
