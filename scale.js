// Пересчёт ингредиентов и количеств в тексте по весу основного продукта (T-10).
// Не меняет app.js: после отрисовки страницы рецепта добавляет блок «Пересчёт»,
// подменяет текст пунктов списков, шагов и заметок.
(function () {
  'use strict';

  var MIN_KG = 0.1;
  var MAX_KG = 20;
  var WEIGHT = { 'г': 0.001, 'кг': 1 };
  var BIG = { 'г': 'кг', 'мл': 'л' };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  // Число без хвостовых нулей, с десятичной запятой
  function trim(n, d) { return String(parseFloat(n.toFixed(d))).replace('.', ','); }

  // Число и единица после умножения: г и мл от 1000 переводятся в кг и л
  function fmt(value, unit) {
    if (has(BIG, unit)) {
      if (value >= 1000) return { n: trim(value / 1000, 2), u: BIG[unit] };
      if (value >= 100) return { n: trim(value, 0), u: unit };
      return { n: trim(value, value >= 1 ? 1 : 2), u: unit };
    }
    if (unit === 'кг' || unit === 'л') return { n: trim(value, 2), u: unit };
    return { n: trim(value, value >= 1 ? 1 : 2), u: unit };
  }

  // «80–100 г» при k = 1 остаётся как в данных
  function scaleQty(qty, qmax, unit, k) {
    if (Math.abs(k - 1) < 1e-9) {
      return { q: String(qty).replace('.', ',') + (isNum(qmax) ? '–' + String(qmax).replace('.', ',') : ''), u: unit };
    }
    var a = fmt(qty * k, unit);
    if (!isNum(qmax)) return { q: a.n, u: a.u };
    var b = fmt(qmax * k, unit);
    if (a.u !== b.u) {
      // обе границы в одной (большей) единице
      var big = has(BIG, unit) ? BIG[unit] : unit;
      a = { n: trim(qty * k / 1000, 2), u: big };
      b = { n: trim(qmax * k / 1000, 2), u: big };
    }
    return { q: a.n + '–' + b.n, u: b.u };
  }

  // ---------- Количества внутри текста (шаги, заметки, «Вариант») ----------
  // Пересчитываются только г, мл, л, ст. л., ч. л., «рассчитан на N кг» и «N–M порций».
  // Время, температуры, размеры (см, мм, мкм) и справочные фразы вроде «с исходной на 2,5–2,7 кг» не трогаются.
  var NUM = '(\\d+(?:[.,]\\d+)?)';
  var AMOUNT_RE = new RegExp(NUM + '(?:\\s*[–-]\\s*' + NUM + ')?\\s+(г|мл|л|ст\\. л\\.|ч\\. л\\.)(?![\\p{L}])', 'gu');
  var KG_RE = new RegExp('(рассчитан[а-я]*\\s+на\\s+)' + NUM + '(\\s+кг)(?![\\p{L}])', 'gu');
  var PORTION_RE = new RegExp('(\\d+)(?:\\s*[–-]\\s*(\\d+))?(\\s+)(порци[яий])', 'gu');

  function pnum(s) { return parseFloat(String(s).replace(',', '.')); }
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function scaleText(s, k) {
    if (Math.abs(k - 1) < 1e-9) return s;
    return String(s)
      .replace(KG_RE, function (m, pre, a, post) {
        return pre + scaleQty(pnum(a), undefined, 'кг', k).q + post;
      })
      .replace(AMOUNT_RE, function (m, a, b, unit) {
        var r = scaleQty(pnum(a), b ? pnum(b) : undefined, unit, k);
        return r.q + ' ' + r.u;
      })
      .replace(PORTION_RE, function (m, a, b, sp) {
        var lo = Math.max(1, Math.round(pnum(a) * k));
        var hi = b ? Math.max(lo, Math.round(pnum(b) * k)) : lo;
        var last = b ? hi : lo;
        return (b && hi !== lo ? lo + '–' + hi : String(lo)) + sp + plural(last, 'порция', 'порции', 'порций');
      });
  }

  // Та же сборка текста, что ingText в app.js, но с пересчитанным количеством
  function itemText(x, k) {
    var unit = typeof x.unit === 'string' ? x.unit : '';
    var q = '';
    var parts = [];
    if (isNum(x.qty)) {
      var s = scaleQty(x.qty, x.qty_max, unit, k);
      q = s.q;
      unit = s.u;
    } else {
      q = typeof x.qty === 'string' ? x.qty : '';
      if (q && typeof x.qty_max === 'string' && x.qty_max) q += '–' + x.qty_max;
    }
    if (unit) q += (q ? ' ' : '') + unit;
    if (q) parts.push(q);
    if (typeof x.note === 'string' && x.note) parts.push(scaleText(x.note, k));
    if (x.optional === true) parts.push('по желанию');
    var item = (typeof x.item === 'string' || typeof x.item === 'number') ? String(x.item) : '';
    return item + (parts.length ? (item ? ' — ' : '') + parts.join(', ') : '');
  }

  function scalable(x) {
    return !!x && typeof x === 'object' && !Array.isArray(x) && isNum(x.qty);
  }
  function weightKg(x) {
    if (!scalable(x) || typeof x.unit !== 'string' || !has(WEIGHT, x.unit) || x.qty <= 0) return 0;
    return x.qty * WEIGHT[x.unit];
  }
  // Основной продукт: ингредиент с base: true; если пометки нет — первый ингредиент с весом
  function findBase(list) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].base === true && weightKg(list[i])) return list[i];
    for (i = 0; i < list.length; i++) if (weightKg(list[i])) return list[i];
    return null;
  }

  function parseWeight(s) {
    s = String(s).replace(/\\s+/g, '').replace(',', '.');
    if (!/^\\d+(\\.\\d+)?$/.test(s)) return null;
    var v = parseFloat(s);
    return v >= MIN_KG && v <= MAX_KG ? v : null;
  }

  if (typeof window !== 'undefined' && window.__scaleTest) { window.__scaleTest.scaleText = scaleText; window.__scaleTest.itemText = itemText; return; }

  var app = document.getElementById('app');
  if (!app || !window.MutationObserver) return;
  var recipes = null;
  var loading = false;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function hasNitrite(items) {
    return items.some(function (x) {
      var s = x && typeof x === 'object' ? x.item : x;
      return /нитрит/i.test(String(s));
    });
  }

  function lastTextNode(e) {
    var n = e.lastChild;
    return n && n.nodeType === 3 ? n : null;
  }

  function enhance() {
    var art = app.querySelector('article.recipe');
    if (!art || art.getAttribute('data-scale')) return;
    if (!recipes) { load(); return; }
    var m = location.hash.match(/^#\\/r\\/(.+)$/);
    if (!m) return;
    var id;
    try { id = decodeURIComponent(m[1]); } catch (e) { return; }
    art.setAttribute('data-scale', '1');
    var r = recipes.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!r || !Array.isArray(r.ingredients)) return;
    var base = findBase(r.ingredients);
    if (!base) return;

    var lists = art.querySelectorAll('ul.ingredients');
    var marinade = r.bbq && Array.isArray(r.bbq.marinade) && r.bbq.marinade.length ? r.bbq.marinade : null;
    var targets = [{ ul: lists[0], items: r.ingredients }];
    if (marinade) targets.push({ ul: lists[1], items: marinade });
    for (var t = 0; t < targets.length; t++) {
      if (!targets[t].ul || targets[t].ul.children.length !== targets[t].items.length) return;
      targets[t].orig = [].map.call(targets[t].ul.children, function (li) { return li.textContent; });
    }

    // Текстовые блоки: шаги, заметки, пояснение к маринаду, «Вариант»
    var texts = [];
    [].forEach.call(art.querySelectorAll('ol.steps > li > span:last-child, p.subnote, div.notes'), function (e) {
      var node = lastTextNode(e);
      if (!node) return;
      var orig = node.nodeValue;
      if (scaleText(orig, 2) !== orig) texts.push({ node: node, orig: orig });
    });

    var baseKg = weightKg(base);
    var nitrite = !!marinade && hasNitrite(marinade);
    var nitriteDry = !nitrite && hasNitrite(r.ingredients);

    var box = el('div', 'scale');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Пересчёт по весу');
    box.appendChild(el('p', 'scale-base', 'Основной продукт: ' + String(base.item) + ', по рецепту ' + trim(baseKg, 2) + '\\u00a0кг'));
    var row = el('div', 'scale-row');
    var field = el('div', 'field');
    var label = el('label', 'label', 'Вес, кг');
    label.setAttribute('for', 'scale-w');
    var input = el('input', 'input');
    input.id = 'scale-w';
    input.type = 'text';
    input.setAttribute('inputmode', 'decimal');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-describedby', 'scale-msg');
    input.value = trim(baseKg, 2);
    field.appendChild(label);
    field.appendChild(input);
    var reset = el('button', 'btn', 'Сбросить');
    reset.type = 'button';
    row.appendChild(field);
    row.appendChild(reset);
    var msg = el('p', 'scale-msg');
    msg.id = 'scale-msg';
    msg.setAttribute('aria-live', 'polite');
    msg.hidden = true;
    box.appendChild(row);
    box.appendChild(msg);

    var h2 = [].filter.call(art.querySelectorAll('h2'), function (h) { return h.textContent === 'Ингредиенты'; })[0];
    if (!h2) return;
    h2.parentNode.insertBefore(box, lists[0]);

    function apply(k) {
      var same = Math.abs(k - 1) < 1e-9;
      targets.forEach(function (tg) {
        for (var i = 0; i < tg.items.length; i++) {
          var li = tg.ul.children[i];
          var x = tg.items[i];
          if (same) { li.textContent = tg.orig[i]; continue; }
          if (scalable(x)) { li.textContent = itemText(x, k); continue; }
          li.textContent = tg.orig[i];
          if (/\\d/.test(tg.orig[i])) li.appendChild(el('span', 'scale-skip', ' (не пересчитано)'));
        }
      });
      texts.forEach(function (tx) { tx.node.nodeValue = same ? tx.orig : scaleText(tx.orig, k); });
    }
    function show(text, isError) {
      msg.hidden = !text;
      msg.textContent = text || '';
      msg.className = 'scale-msg ' + (isError ? 'error-msg' : 'scale-warn');
      if (isError) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    function update() {
      var w = parseWeight(input.value);
      if (w === null) { show('Введите вес от 0,1 до 20\\u00a0кг, например 1,5.', true); return; }
      var k = w / baseKg;
      apply(k);
      if (Math.abs(k - 1) < 1e-9) { show('', false); return; }
      var text = 'Количества в шагах и заметках пересчитаны; время и температуры не меняются. Строки с пометкой «не пересчитано» проверьте вручную.';
      if (nitrite) text += ' Мясо должно быть полностью покрыто рассолом; нитритная соль считается пропорционально весу мяса.';
      else if (nitriteDry) text += ' Нитритная соль считается пропорционально весу мяса: сверьте дозу с инструкцией на упаковке вашей смеси и не превышайте её.';
      show(text, false);
    }
    input.addEventListener('input', update);
    reset.addEventListener('click', function () {
      input.value = trim(baseKg, 2);
      update();
    });
  }

  function load() {
    if (loading) return;
    loading = true;
    window.RecipesData.load()
      .then(function (data) {
        recipes = data.recipes;
        enhance();
      })
      .catch(function () { loading = false; });
  }

  new MutationObserver(enhance).observe(app, { childList: true });
  enhance();
})();
