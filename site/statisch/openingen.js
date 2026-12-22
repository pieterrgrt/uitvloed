// uitvloed — hoofdpagina: de tekst van het gekozen boek stroomt uit de rug over het veld en laat de beginletter vrij.
// Eén canvas, dat stilstaat zodra alles op zijn plek is. Zonder dit script staat de tekst gewoon op de pagina.
(function () {
  'use strict';
  var vlak = document.querySelector('[data-stroom]');
  var canvas = vlak && vlak.querySelector('canvas');
  var g = canvas && canvas.getContext('2d');
  var knoppen = Array.prototype.slice.call(document.querySelectorAll('.uv-rug input'));
  if (!g || !knoppen.length || !window.fetch || !document.fonts) return;

  var stil = matchMedia('(prefers-reduced-motion: reduce)');
  var stijl = getComputedStyle(document.documentElement);
  var INKT = stijl.getPropertyValue('--wijn').trim();
  var LICHT = stijl.getPropertyValue('--goud-licht').trim();
  var LETTER = 'italic 800 100px "EB Garamond"';
  var DUUR = 2400;

  var teksten = {};
  var nu = [];      // de letters op het veld: {t, x, y} plus hun baan
  var oud = [];     // de letters van het vorige boek, op weg terug de rug in
  var vorm = null;  // plaats en maat van de beginletter
  var maat = null;  // corps en regelhoogte
  var gekozen = null;
  var breedte = 0;
  var begin = 0;
  var beeld = 0;

  function haal(nummer) {
    if (!teksten[nummer]) {
      teksten[nummer] = fetch('/openingen/' + nummer + '.txt').then(function (r) {
        if (!r.ok) throw new Error('Opening ' + nummer + ' niet gevonden.');
        return r.text();
      }).then(function (t) { return t.trim() + ' '; });
      teksten[nummer].catch(function () { delete teksten[nummer]; });
    }
    return teksten[nummer];
  }

  function tekenLetter(c) {
    c.font = LETTER;
    c.translate(vorm.x, vorm.y);
    c.scale(vorm.s, vorm.s);
    c.fillText(vorm.t, 0, 0);
  }

  // Zet de tekst in kolommen om de letter heen en geeft de plaats van elk teken.
  function zet(tekst, letter) {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    var corps = w < 720 ? 13 : w < 1600 ? 15 : 17;
    maat = { font: corps + 'px "EB Garamond"', regel: Math.round(corps * 1.02) };
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = LETTER;
    var m = g.measureText(letter);
    var mw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    var mh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    var s = Math.min((w - 40) / mw, (h - 44) / mh);
    vorm = { t: letter, s: s, x: (w - mw * s) / 2 + m.actualBoundingBoxLeft * s, y: (h - mh * s) / 2 + m.actualBoundingBoxAscent * s };

    // De letter met een rand eromheen als masker: daar komt geen tekst.
    var masker = document.createElement('canvas');
    masker.width = w; masker.height = h;
    var q = masker.getContext('2d', { willReadFrequently: true });
    tekenLetter(q);
    q.lineJoin = 'round'; q.lineWidth = 12 / s; q.strokeText(letter, 0, 0);
    var px = q.getImageData(0, 0, w, h).data;
    function bezet(x, y) { return px[((y | 0) * w + (x | 0)) * 4 + 3] > 90; }

    function dicht(x, y) { return bezet(x, y) || bezet(x, y - hoogte); }
    function vrij(x, y, tot) { var e = x; while (e < tot && e - x < corps * 1.5 && !dicht(e, y)) e += 2; return e - x; }

    var hoogte = corps * 0.42;
    var marge = w < 720 ? 10 : 24, goot = 26;
    var kolommen = Math.max(1, Math.round((w - marge * 2) / 420));
    var kolom = (w - marge * 2 - goot * (kolommen - 1)) / kolommen;
    var br = {}, uit = [], k = 0;
    g.font = maat.font;
    for (var i = 0; i < kolommen; i++) {
      var links = marge + i * (kolom + goot), rechts = links + kolom;
      for (var y = corps + 2; y < h - 4; y += maat.regel) {
        var x = links, los = true;
        while (x < rechts) {
          // Een strook smaller dan een paar tekens blijft leeg; losse letters naast de vorm lezen als ruis.
          if (los && vrij(x, y, rechts) < corps * 1.5) { x += 2; continue; }
          var t = tekst[k % tekst.length];
          if (t === ' ' && los) { k++; continue; }
          var cw = br[t] || (br[t] = g.measureText(t).width);
          if (x + cw > rechts) break;
          if (dicht(x, y) || dicht(x + cw, y)) { x += 2; los = true; continue; }
          if (t !== ' ') uit.push({ t: t, x: x, y: y, v: 0, sx: x, b: 0 });
          x += cw; k++; los = false;
        }
      }
    }
    return uit;
  }

  function mond(knop) {
    var a = knop.parentNode.getBoundingClientRect(), b = canvas.getBoundingClientRect();
    return { x: a.left - b.left + a.width / 2, b: Math.min(a.width * 0.35, 90) };
  }

  function teken(e) {
    var w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
      canvas.width = Math.round(w * r); canvas.height = Math.round(h * r);
    }
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    var zicht = Math.max(0, Math.min(1, (e - 800) / 700));
    if (zicht) {
      g.save(); g.globalAlpha = zicht; g.fillStyle = LICHT; tekenLetter(g); g.restore();
    }
    g.font = maat.font; g.fillStyle = INKT;
    var i, d, u, v;
    for (i = 0; i < oud.length; i++) {
      d = oud[i]; u = (e - d.v) / 520;
      if (u >= 1) continue;
      v = u <= 0 ? 0 : u * u * u;
      g.fillText(d.t, d.x + (d.sx - d.x) * v, d.y + (h + 20 - d.y) * v);
    }
    for (i = 0; i < nu.length; i++) {
      d = nu[i]; u = (e - d.v) / 820;
      if (u <= 0) continue;
      v = u >= 1 ? 1 : 1 - Math.pow(1 - u, 3);
      g.fillText(d.t, d.sx + (d.x - d.sx) * v + (u < 1 ? Math.sin(v * Math.PI) * d.b : 0), h + 20 + (d.y - h - 20) * v);
    }
  }

  function stop() {
    cancelAnimationFrame(beeld);
    beeld = 0; oud = [];
    if (vorm) teken(DUUR * 10);
  }
  function lus(t) {
    var e = t - begin;
    if (e >= DUUR) return stop();
    teken(Math.max(0, e));
    beeld = requestAnimationFrame(lus);
  }

  function kies(knop, direct) {
    var vorige = gekozen;
    gekozen = knop;
    return haal(knop.value).then(function (tekst) {
      if (gekozen !== knop) return;
      cancelAnimationFrame(beeld);
      var terug = nu;
      nu = zet(tekst, knop.dataset.letter);
      vlak.classList.remove('is-gewoon');
      vlak.classList.add('is-getekend');
      breedte = canvas.clientWidth;
      if (direct || stil.matches) return stop();
      var van = mond(knop), naar = mond(vorige || knop), n = nu.length;
      nu.forEach(function (d, j) {
        d.v = 400 + (j / n) * 950 + Math.random() * 160;
        d.sx = van.x + (Math.random() - 0.5) * van.b;
        d.b = (Math.random() - 0.5) * 150;
      });
      terug.forEach(function (d) { d.v = Math.random() * 380; d.sx = naar.x + (Math.random() - 0.5) * naar.b; });
      oud = terug;
      begin = performance.now();
      beeld = requestAnimationFrame(lus);
    }).catch(function () {
      // Tekst niet op te halen: dan de gewone tekst op de pagina laten zien.
      if (gekozen !== knop) return;
      cancelAnimationFrame(beeld);
      nu = []; oud = []; vorm = null;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      vlak.classList.remove('is-getekend');
      vlak.classList.add('is-gewoon');
    });
  }

  knoppen.forEach(function (knop) {
    knop.addEventListener('change', function () { kies(knop); });
  });

  var eerste = knoppen.filter(function (k) { return k.checked; })[0] || knoppen[0];
  Promise.all([document.fonts.load(LETTER), document.fonts.load('15px "EB Garamond"')]).catch(function () {}).then(function () {
    return kies(eerste);
  }).then(function () {
    if ('ResizeObserver' in window) {
      new ResizeObserver(function () {
        if (canvas.clientWidth !== breedte || Math.abs(canvas.height / Math.min(window.devicePixelRatio || 1, 2) - canvas.clientHeight) > 1) kies(gekozen, true);
      }).observe(vlak);
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { if (!e[0].isIntersecting && beeld) stop(); }).observe(vlak);
    }
    knoppen.forEach(function (k) { haal(k.value).catch(function () {}); });
  });
})();
