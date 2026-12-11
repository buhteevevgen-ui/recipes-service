/* Тема оформления (T-13, T-14, T-17): применяется в <head> до отрисовки, без мерцания.
   Сохранённый выбор главнее prefers-color-scheme; без localStorage — без сохранения.
   Темы: ember («Жар») и classic («Классика»); старое значение parchment читается как classic.
   Огни «Жара» рисует fire.js. */
(function () {
  'use strict';
  var KEY = 'rs-theme';
  var THEMES = ['ember', 'classic'];
  var COLORS = { ember: '#0e0a08', classic: '#f6f1e9' };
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

  apply(initial());

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme'));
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
