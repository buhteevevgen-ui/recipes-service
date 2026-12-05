/* Тема оформления (T-13, T-14, T-17): применяется в <head> до отрисовки, без мерцания.
   Сохранённый выбор главнее prefers-color-scheme; без localStorage — без сохранения.
   Темы: ember («Жар») и classic («Классика»); старое значение parchment читается как classic. */
(function () {
  'use strict';
  var KEY = 'rs-theme';
  var THEMES = ['ember', 'classic'];
  var COLORS = { ember: '#0e0a08', classic: '#eef1fb' };
  var root = document.documentElement;

  function saved() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function save(v) {
    try { window.localStorage.setItem(KEY, v); } catch (e) { /* хранилище недоступно */ }
  }
  function initial() {
    var s = saved();
    if (THEMES.indexOf(s) !== -1) return s;
    if (s === 'parchment') return 'classic';
    if (s !== null) return 'ember';
    var light = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    return light ? 'classic' : 'ember';
  }
  function apply(name) {
    root.setAttribute('data-theme', name);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', COLORS[name]);
    var btns = document.querySelectorAll('[data-theme-set]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-theme-set') === name ? 'true' : 'false');
    }
  }

  function node(tag, cls) {
    var e = document.createElement(tag);
    e.className = cls;
    return e;
  }
  // Два кадра пиксельного пламени: поочередно показываются через CSS
  function addFrames(parent) {
    parent.appendChild(node('i', 'pf fa'));
    parent.appendChild(node('i', 'pf fb'));
  }
  // Огни «Жара»: декор, скрыт от скринридеров; в других темах не показывается (CSS).
  // Пламя по краям экрана, пиксельные искры по всему экрану и ряд пламени в конце страницы.
  function addFire() {
    if (document.querySelector('.fire') || !document.body) return;
    var fire = node('div', 'fire');
    fire.setAttribute('aria-hidden', 'true');
    var left = node('div', 'fire-side fire-left');
    var right = node('div', 'fire-side fire-right');
    addFrames(left);
    addFrames(right);
    var embers = node('div', 'embers');
    var colors = ['#ffc933', '#ff7a1a', '#fff3b0', '#ff7a1a'];
    for (var i = 0; i < 30; i++) {
      var e = document.createElement('i');
      e.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
      e.style.setProperty('--s', (Math.random() < 0.6 ? 4 : 6) + 'px');
      e.style.setProperty('--d', (6 + Math.random() * 7).toFixed(1) + 's');
      e.style.setProperty('--delay', (-Math.random() * 12).toFixed(1) + 's');
      e.style.setProperty('--dx', Math.round(Math.random() * 120 - 60) + 'px');
      e.style.setProperty('--c', colors[i % colors.length]);
      embers.appendChild(e);
    }
    fire.appendChild(left);
    fire.appendChild(right);
    fire.appendChild(embers);
    document.body.insertBefore(fire, document.body.firstChild);
    var floor = node('div', 'fire-floor');
    floor.setAttribute('aria-hidden', 'true');
    addFrames(floor);
    document.body.appendChild(floor);
  }

  apply(initial());

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme'));
    addFire();
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-theme-set]') : null;
      if (!t) return;
      var name = t.getAttribute('data-theme-set');
      if (THEMES.indexOf(name) === -1) return;
      apply(name);
      save(name);
    });
    // Полоса разделов прокручивается по горизонтали; браузер не докручивает
    // частично видимый чип, получивший фокус, — докручиваем сами (с учётом scroll-padding-inline).
    document.addEventListener('focusin', function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest('.sections') && t.scrollIntoView) {
        t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  });
})();
