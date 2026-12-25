// Сервис рецептов — статическая страница. Данные берутся из data/ (загрузка — в data.js).
(function () {
  'use strict';

  // Те же правила поиска, что в recipes.py
  var WEIGHTS = { title: 5, topics: 3, ingredients: 2, steps: 1, notes: 1, bbq: 1 };
  var STEM_LEN = 5;

  var app = document.getElementById('app');
  var countEl = document.getElementById('count');
  var recipes = [];
  var sections = [];
  var topics = [];
  var recipeTopics = {};
  var synonyms = {};
  var vocab = [];
  var wordCache = {};
  var state = { q: '', section: '', topic: '' };

  function normalize(text) {
    var words = String(text || '').toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) || [];
    return words.map(function (w) { return w.slice(0, STEM_LEN); });
  }
  // «голубого сыра» найдёт «голубым сыром», «грибы» найдёт «грибами»
  function match(word, stem) {
    if (stem.length < 3 || word.length < 3) return word.indexOf(stem) === 0;
    var n = Math.max(3, Math.min(word.length, stem.length) - 1);
    return word.slice(0, n) === stem.slice(0, n);
  }
  // Синонимы сравниваются по основе целиком (у коротких слов — по началу), чтобы «паста» не находила «пастрами»
  function same(word, stem) {
    return word === stem || (stem.length < STEM_LEN && word.indexOf(stem) === 0);
  }
  // Опечатка в одну букву: замена, пропуск, лишняя буква или две соседние буквы наоборот
  function near(a, b) {
    if (a === b) return true;
    if (a.length !== b.length) {
      if (Math.abs(a.length - b.length) > 1) return false;
      var s = a.length < b.length ? a : b, l = a.length < b.length ? b : a;
      for (var k = 0; k < l.length; k++) if (l.slice(0, k) + l.slice(k + 1) === s) return true;
      return false;
    }
    var d = [];
    for (var i = 0; i < a.length; i++) if (a.charAt(i) !== b.charAt(i)) d.push(i);
    if (d.length === 1) return true;
    return d.length === 2 && d[1] === d[0] + 1 && a.charAt(d[0]) === b.charAt(d[1]) && a.charAt(d[1]) === b.charAt(d[0]);
  }
  function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i], rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // Группы синонимов из data/index.json: [["курица", "кура"], ...] -> { основа: [основы остальных слов группы] }
  function buildSynonyms(groups) {
    var map = {};
    (Array.isArray(groups) ? groups : []).forEach(function (g) {
      if (!Array.isArray(g)) return;
      var stems = g.map(function (w) { return normalize(w)[0]; }).filter(Boolean);
      stems.forEach(function (s) {
        map[s] = (map[s] || []).concat(stems.filter(function (o) { return o !== s; }));
      });
    });
    return map;
  }
  function alternatives(stem) {
    var alts = [];
    for (var key in synonyms) {
      if (same(key, stem) || same(stem, key)) {
        synonyms[key].forEach(function (s) { if (s !== stem && alts.indexOf(s) === -1) alts.push(s); });
      }
    }
    return alts;
  }
  // Ингредиент — строка или объект { item, qty, qty_max, unit, note, optional }.
  // Текст для показа и поиска: «item — qty[–qty_max] unit, note, по желанию»; строка возвращается как есть.
  function ingNum(v) {
    if (typeof v === 'number' && isFinite(v)) return String(v).replace('.', ',');
    return typeof v === 'string' ? v : '';
  }
  function ingText(x) {
    if (typeof x === 'string') return x;
    if (!x || typeof x !== 'object' || Array.isArray(x)) return x == null ? '' : String(x);
    var q = ingNum(x.qty), qmax = ingNum(x.qty_max), parts = [];
    if (q && qmax) q += '–' + qmax;
    if (typeof x.unit === 'string' && x.unit) q += (q ? ' ' : '') + x.unit;
    if (q) parts.push(q);
    if (typeof x.note === 'string' && x.note) parts.push(x.note);
    if (x.optional === true) parts.push('по желанию');
    var item = (typeof x.item === 'string' || typeof x.item === 'number') ? String(x.item) : '';
    return item + (parts.length ? (item ? ' — ' : '') + parts.join(', ') : '');
  }
  function fieldText(r, f) {
    if (f === 'topics') return topicIdsOf(r).map(topicTitle).join(' ');
    if (f === 'bbq') {
      var b = r.bbq;
      if (!b) return '';
      var parts = [b.meat, b.wood, b.heat, b.marinade_note, b.marinade_variant].concat((Array.isArray(b.marinade) ? b.marinade : []).map(ingText), b.tips || []);
      (Array.isArray(b.summary) ? b.summary : []).forEach(function (f) { parts.push(f.label, f.value, f.note); });
      (Array.isArray(b.stages) ? b.stages : []).forEach(function (s) { parts.push(s.title, s.note); });
      return parts.join(' ');
    }
    var v = r[f];
    if (f === 'ingredients' && Array.isArray(v)) return v.map(ingText).join(' ');
    return Array.isArray(v) ? v.join(' ') : String(v || '');
  }
  function fieldWords(r, f) {
    var key = r.id + '|' + f;
    if (!wordCache[key]) wordCache[key] = normalize(fieldText(r, f));
    return wordCache[key];
  }
  // Каждое слово запроса должно встретиться: по основе, по синониму или (если ничего нет) с опечаткой в одну букву
  function score(r, stems) {
    var total = 0;
    for (var i = 0; i < stems.length; i++) {
      var stem = stems[i], alts = alternatives(stem), found = 0, f, words;
      for (f in WEIGHTS) {
        words = fieldWords(r, f);
        found += words.filter(function (w) { return match(w, stem) || alts.some(function (a) { return same(w, a); }); }).length * WEIGHTS[f];
      }
      if (!found && stem.length === STEM_LEN) {
        for (f in WEIGHTS) {
          words = fieldWords(r, f);
          found += words.filter(function (w) { return w.length === STEM_LEN && near(w, stem); }).length * WEIGHTS[f];
        }
      }
      if (!found) return 0;
      total += found;
    }
    return total;
  }
  // Подсказка при пустом результате: ближайшие слова из названий, тем и разделов (до 2 ошибок)
  function suggestWords(q) {
    var out = [];
    (String(q).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).forEach(function (w) {
      var n = w.replace(/ё/g, 'е');
      if (n.length < 5) return;
      var best = null, bestD = 3;
      vocab.forEach(function (v) {
        var d = editDistance(n, v.norm, 2);
        if (d < bestD) { best = v; bestD = d; }
      });
      if (best && best.norm !== n && out.indexOf(best.show) === -1) out.push(best.show);
    });
    return out.slice(0, 3);
  }
  function buildVocab() {
    var seen = {};
    var texts = recipes.map(function (r) { return r.title; })
      .concat(topics.map(function (t) { return t.title; }), sections.map(function (s) { return s.title; }));
    texts.forEach(function (t) {
      (String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).forEach(function (w) {
        var n = w.replace(/ё/g, 'е');
        if (n.length >= 5 && !seen[n]) { seen[n] = true; vocab.push({ norm: n, show: w }); }
      });
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Подсветка идёт по исходному тексту, экранируется каждый кусок отдельно
  function highlight(text, stems) {
    text = String(text);
    if (!stems.length) return esc(text);
    var out = '', last = 0, re = /[\p{L}\p{N}]+/gu, m;
    while ((m = re.exec(text))) {
      var w = m[0], n = w.toLowerCase().replace(/ё/g, 'е');
      out += esc(text.slice(last, m.index));
      out += stems.some(function (s) { return match(n.slice(0, STEM_LEN), s); }) ? '<mark>' + esc(w) + '</mark>' : esc(w);
      last = m.index + w.length;
    }
    return out + esc(text.slice(last));
  }
  // Неразрывные пробелы: «74 °C», «1 ч», «лучше 5», «+ отдых» и диапазоны «110–120» не рвутся при переносе
  function tight(s) {
    return String(s)
      .replace(/(\d) (°C|ч|мин|сут|кг|г|мл)(?![\p{L}])/gu, '$1\u00a0$2')
      .replace(/(\p{L}) (\d)/gu, '$1\u00a0$2')
      .replace(/\+ /g, '+\u00a0')
      .replace(/(\d)–(?=\d)/g, '$1\u2060–\u2060');
  }
  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }
  var BASE_TITLE = 'Сервис рецептов';
  function setTitle(part) { document.title = part ? part + ' — ' + BASE_TITLE : BASE_TITLE; }
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function metaLine(r) {
    var parts = [];
    if (r.time_minutes) parts.push(esc(r.time_minutes) + ' мин');
    if (r.servings) parts.push(esc(r.servings) + ' ' + plural(r.servings, 'порция', 'порции', 'порций'));
    if (r.bbq && r.bbq.meat) parts.push(esc(r.bbq.meat));
    if (r.ingredients) parts.push(r.ingredients.length + ' ' + plural(r.ingredients.length, 'ингредиент', 'ингредиента', 'ингредиентов'));
    return parts.map(function (p) { return '<span>' + p + '</span>'; }).join('');
  }

  function inSection(r, id) { return !id || (r.sections || []).indexOf(id) !== -1; }
  function sectionTitle(id) {
    var s = sections.filter(function (x) { return x.id === id; })[0];
    return s ? s.title : id;
  }
  // Темы рецептов лежат в data/index.json (см. data.js)
  function topicIdsOf(r) { return recipeTopics[String(r.id)] || []; }
  function inTopic(r, id) { return !id || topicIdsOf(r).indexOf(id) !== -1; }
  function topicTitle(id) {
    var t = topics.filter(function (x) { return x.id === id; })[0];
    return t ? t.title : id;
  }
  // Адрес списка: #/ , #/s/<раздел> , #/t/<тема> , #/s/<раздел>/t/<тема>
  function listHref(section, topic) {
    var h = '#/';
    if (section) h += 's/' + encodeURIComponent(section);
    if (topic) h += (section ? '/' : '') + 't/' + encodeURIComponent(topic);
    return h;
  }
  function filterTitle() {
    var parts = [];
    if (state.section) parts.push(sectionTitle(state.section));
    if (state.topic) parts.push(topicTitle(state.topic));
    return parts.join(' · ');
  }

  // ---------- Карточка «Кратко» (гриль и смокер) ----------
  // bbq.summary: [{label, value, note}] — крупные факты; bbq.tips: [строки] — важные фишки.
  // Если summary не задан, факты собираются из chamber_temp_c, target_internal_c и marinade_days.
  function bbqSummary(b) {
    var facts = Array.isArray(b.summary) ? b.summary : null;
    if (!facts) {
      facts = [];
      if (b.chamber_temp_c) facts.push({ label: 'Камера', value: b.chamber_temp_c + ' °C' });
      if (b.target_internal_c) facts.push({ label: 'Внутри', value: b.target_internal_c + ' °C' });
      if (b.marinade_days) facts.push({ label: 'Маринование', value: b.marinade_days + ' сут.' });
    }
    var tips = Array.isArray(b.tips) ? b.tips : [];
    if (!facts.length && !tips.length) return '';
    return '<section class="summary"><h2>Кратко</h2>' +
      (facts.length ? '<dl class="facts">' + facts.map(function (f) {
        return '<div><dt>' + esc(f.label) + '</dt><dd>' + esc(tight(f.value)) +
          (f.note ? ' <small>' + esc(tight(f.note)) + '</small>' : '') + '</dd></div>';
      }).join('') + '</dl>' : '') +
      (tips.length ? '<ul class="tips">' + tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
      '</section>';
  }
  function bbqMarinade(b) {
    if (!(b.marinade || []).length) return '';
    return '<h2>Маринад</h2>' +
      '<ul class="ingredients">' + b.marinade.map(function (x) { return '<li>' + esc(ingText(x)) + '</li>'; }).join('') + '</ul>' +
      (b.marinade_note ? '<p class="subnote">' + esc(b.marinade_note) + '</p>' : '') +
      (b.marinade_variant ? '<div class="notes variant"><strong>Вариант</strong>' + esc(b.marinade_variant) + '</div>' : '');
  }
  function bbqStages(b) {
    if (!(b.stages || []).length) return '';
    return '<h2>Режим</h2><ol class="stages">' + b.stages.map(function (s) {
      var chips = [];
      if (s.temp_c) chips.push('Камера ' + s.temp_c + ' °C');
      if (s.time) chips.push(s.time);
      if (s.internal_c) chips.push('Внутри ' + s.internal_c + ' °C');
      return '<li class="stage"><h3>' + esc(s.title || '') + '</h3>' +
        (chips.length ? '<div class="chips">' + chips.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') + '</div>' : '') +
        (s.note ? '<p>' + esc(s.note) + '</p>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  // ---------- Список ----------
  // Числа у разделов считаются с учётом выбранной темы, у тем — с учётом выбранного раздела
  function renderList() {
    setTitle(filterTitle());

    var nav = '<nav class="sections" aria-label="Разделы">' +
      [{ id: '', title: 'Все' }].concat(sections).map(function (x) {
        var n = recipes.filter(function (r) { return inSection(r, x.id) && inTopic(r, state.topic); }).length;
        return '<a class="section" href="' + esc(listHref(x.id, state.topic)) + '"' +
          (state.section === x.id ? ' aria-current="page"' : '') + '>' + esc(x.title) + ' <span>' + n + '</span></a>';
      }).join('') + '</nav>';

    // Темы без рецептов не показываются; выбранная тема остаётся, чтобы её можно было снять
    var shownTopics = topics.map(function (t) {
      return { t: t, n: recipes.filter(function (r) { return inSection(r, state.section) && inTopic(r, t.id); }).length };
    }).filter(function (x) { return x.n > 0 || x.t.id === state.topic; });
    var topicNav = shownTopics.length ? '<nav class="sections topics" aria-label="Темы">' +
      shownTopics.map(function (x) {
        var on = state.topic === x.t.id;
        return '<a class="section topic" href="' + esc(listHref(state.section, on ? '' : x.t.id)) + '"' +
          (on ? ' aria-current="true"' : '') + '>' + esc(x.t.title) + ' <span>' + x.n + '</span></a>';
      }).join('') + '</nav>' : '';

    // Скрытый h1: единственный заголовок первого уровня на списке и в разделе
    app.innerHTML = '<h1 class="visually-hidden">' + (filterTitle() ? esc(filterTitle()) : 'Рецепты') + '</h1>' + nav + topicNav +
      '<div class="search"><input id="q" type="search" placeholder="Название, ингредиент или тема" autocomplete="off" aria-label="Поиск рецептов" value="' + esc(state.q) + '"></div>' +
      '<ul class="list" id="list"></ul>';

    var input = document.getElementById('q');
    input.addEventListener('input', function () { state.q = input.value; renderResults(); });
    document.getElementById('list').addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[data-q]') : null;
      if (!a) return;
      e.preventDefault();
      state.q = a.getAttribute('data-q');
      input.value = state.q;
      renderResults();
    });
    renderResults();
  }

  function renderResults() {
    var stems = normalize(state.q);
    var list = recipes
      .filter(function (r) { return inSection(r, state.section) && inTopic(r, state.topic); })
      .map(function (r) { return { r: r, s: stems.length ? score(r, stems) : 1 }; })
      .filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return b.s - a.s || a.r.title.localeCompare(b.r.title, 'ru'); });

    var el = document.getElementById('list');
    if (!list.length) {
      var msg;
      if (!stems.length && state.section && !state.topic) msg = 'В разделе «' + esc(sectionTitle(state.section)) + '» пока нет рецептов.';
      else if (!stems.length && state.topic && !state.section) msg = 'В теме «' + esc(topicTitle(state.topic)) + '» пока нет рецептов.';
      else if (!stems.length && (state.section || state.topic)) msg = 'С такими разделом и темой пока нет рецептов.';
      else {
        msg = 'Ничего не нашлось. Попробуйте другое слово.';
        var hints = suggestWords(state.q);
        if (hints.length) {
          msg += ' Возможно, вы искали: ' + hints.map(function (h) {
            return '<a href="#/" data-q="' + esc(h) + '">' + esc(h) + '</a>';
          }).join(', ') + '.';
        }
      }
      el.innerHTML = '<li class="state">' + msg + '</li>';
      return;
    }
    el.innerHTML = list.map(function (x) {
      return '<li class="item"><a href="#/r/' + esc(encodeURIComponent(x.r.id)) + '"><h2>' + highlight(x.r.title, stems) + '</h2><div class="meta">' + metaLine(x.r) + '</div></a></li>';
    }).join('');
  }

  // ---------- Рецепт ----------
  function renderRecipe(id) {
    var r = recipes.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!r) {
      setTitle('Рецепт не найден');
      app.innerHTML = '<h1 class="visually-hidden">Рецепт не найден</h1><a class="back" href="#/">← Все рецепты</a><p class="state">Такого рецепта нет.</p>';
      return;
    }
    setTitle(r.title);
    var b = r.bbq || null;
    var links = (r.sections || []).map(function (id) {
      return '<a href="' + esc(listHref(id, '')) + '">' + esc(sectionTitle(id)) + '</a>';
    }).concat(topicIdsOf(r).map(function (id) {
      return '<a href="' + esc(listHref('', id)) + '">' + esc(topicTitle(id)) + '</a>';
    }));
    app.innerHTML =
      (state.section || state.topic
        ? '<a class="back" href="' + esc(listHref(state.section, state.topic)) + '">← ' + esc(filterTitle()) + '</a>'
        : '<a class="back" href="#/">← Все рецепты</a>') +
      '<article class="recipe">' +
      (links.length ? '<div class="eyebrow">' + links.join(' · ') + '</div>' : '') +
      '<h1>' + esc(r.title) + '</h1>' +
      '<div class="meta">' + metaLine(r) + '</div>' +
      (b ? bbqSummary(b) : '') +
      '<h2>Ингредиенты</h2>' +
      '<ul class="ingredients">' + (r.ingredients || []).map(function (x) { return '<li>' + esc(ingText(x)) + '</li>'; }).join('') + '</ul>' +
      (b ? bbqMarinade(b) : '') +
      (b ? bbqStages(b) : '') +
      '<h2>Приготовление</h2>' +
      '<ol class="steps">' + (r.steps || []).map(function (x, i) {
        return '<li><span class="num">' + (i + 1) + '</span><span>' + esc(x) + '</span></li>';
      }).join('') + '</ol>' +
      (r.notes ? '<div class="notes"><strong>Заметки</strong>' + esc(r.notes) + '</div>' : '') +
      '</article>';

    window.scrollTo(0, 0);
  }

  // ---------- Маршруты ----------
  function route() {
    var m = location.hash.match(/^#\/r\/(.+)$/);
    if (m) return renderRecipe(safeDecode(m[1]));
    var fm = location.hash.replace(/^#\/?/, '').match(/^(?:s\/([^\/]+))?(?:\/?t\/([^\/]+))?$/);
    state.section = fm && fm[1] ? safeDecode(fm[1]) : '';
    state.topic = fm && fm[2] ? safeDecode(fm[2]) : '';
    renderList();
  }

  window.RecipesData.load()
    .then(function (data) {
      recipes = data.recipes;
      sections = data.sections;
      topics = data.topics || [];
      recipeTopics = data.recipeTopics || {};
      synonyms = buildSynonyms(data.synonyms);
      buildVocab();
      countEl.textContent = recipes.length + ' ' + plural(recipes.length, 'рецепт', 'рецепта', 'рецептов');
      window.addEventListener('hashchange', route);
      route();
    })
    .catch(function () {
      app.innerHTML = '<p class="state">Не удалось загрузить рецепты. Откройте сайт по ссылке GitHub Pages, а не как файл с диска.</p>';
    });
})();
