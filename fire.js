/* Огни «Жара» (T-17): пиксельный огонь в конце страницы, летящие искры и мерцающие огоньки на фоне.
   Два холста с сеткой в 4 CSS-пикселя, масштаб без сглаживания:
   1) фоновый (fire-canvas): fixed на весь экран позади содержимого, на нём только мерцающие огоньки,
      у такого фона нет заметного нижнего края, поэтому сдвиг панелей браузера на телефоне не виден;
   2) огонь (fire-end): absolute в самом низу страницы (внизу body), на нём пламя и искры. Он не fixed:
      на iPhone с Safari 26 фиксированные элементы останавливаются над плавающей нижней панелью и сдвигаются
      вместе с ней, а обычное содержимое страницы заходит под панель и не прыгает.
   Только в теме ember; в других темах холсты скрыты (CSS) и цикл не идёт. При prefers-reduced-motion
   рисуется один неподвижный кадр. Холсты декоративные: pointer-events: none, aria-hidden.
   Высота фонового холста в CSS задаётся в пикселях равной высоте картинки (не растягивается). */
(function () {
  'use strict';
  var root = document.documentElement;
  var CELL = 4;
  var STEP = 1 / 20;
  var FH = 40;
  var FR = 56;
  var PAL_N = 42;
  var MAX_SCREEN_H = 1200;
  var little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var bg = null, fire = null;
  var W = 0, BH = 0, heat = null, sparks = [], lights = [];
  var raf = 0, running = false, lastTs = 0, acc = 0, clock = 0, resizeTimer = 0, lastW = 0, lastH = 0;

  function rgba(r, g, b, a) {
    a = Math.round(a * 255);
    return little ? (((a << 24) | (b << 16) | (g << 8) | r) >>> 0)
                  : (((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
  }

  var stops = [
    [0.00, 0, 0, 0, 0],
    [0.07, 90, 20, 8, 0.28],
    [0.25, 170, 50, 16, 0.62],
    [0.50, 255, 110, 20, 0.86],
    [0.75, 255, 190, 50, 0.95],
    [1.00, 255, 243, 176, 1]
  ];
  var PAL = new Uint32Array(PAL_N);
  (function buildPalette() {
    for (var i = 1; i < PAL_N; i++) {
      var p = i / (PAL_N - 1), k = 1;
      while (k < stops.length - 1 && stops[k][0] < p) k++;
      var a = stops[k - 1], b = stops[k], f = (p - a[0]) / (b[0] - a[0]);
      PAL[i] = rgba(Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f),
                    Math.round(a[3] + (b[3] - a[3]) * f), a[4] + (b[4] - a[4]) * f);
    }
  })();
  var SPARK_COLORS = [[255, 201, 51], [255, 122, 26], [255, 243, 176], [255, 122, 26]];

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function makeLayer(className, cssHeight) {
    var el = document.createElement('canvas');
    el.className = className;
    el.setAttribute('aria-hidden', 'true');
    var c = el.getContext('2d');
    if (!c) return null;
    return { el: el, ctx: c, img: null, buf: null, w: 0, h: 0 };
  }

  function sizeLayer(layer, w, h) {
    layer.w = w; layer.h = h;
    layer.el.width = w; layer.el.height = h;
    layer.el.style.height = (h * CELL) + 'px';
    layer.img = layer.ctx.createImageData(w, h);
    layer.buf = new Uint32Array(layer.img.data.buffer);
  }

  function newSpark(initial) {
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * FR : FR - rnd(0, 8),
      vy: rnd(6, 15),
      ph: rnd(0, 6.28), fr: rnd(0.5, 1.6), amp: rnd(1, 5),
      s: Math.random() < 0.7 ? 1 : 2,
      c: SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0]
    };
  }

  function setup() {
    var w = Math.max(1, root.clientWidth || window.innerWidth);
    var inner = Math.max(1, window.innerHeight);
    var scr = (window.screen && window.screen.height) ? Math.min(window.screen.height, MAX_SCREEN_H) : 0;
    var h = Math.max(inner, scr);
    W = Math.ceil(w / CELL);
    BH = Math.ceil(h / CELL);
    lastW = w; lastH = inner;
    sizeLayer(bg, W, BH);
    sizeLayer(fire, W, FR);
    heat = new Uint8Array(W * FH);
    var ns = Math.max(14, Math.min(40, Math.round(W * FR / 160)));
    var nl = Math.max(24, Math.min(80, Math.round(W * BH / 1800)));
    sparks = [];
    for (var i = 0; i < ns; i++) sparks.push(newSpark(true));
    lights = [];
    for (var j = 0; j < nl; j++) {
      lights.push({ x: Math.random() * W, y: Math.random() * BH, per: rnd(3, 8), ph: rnd(0, 6.28),
                    dy: rnd(0.4, 1.4), c: SPARK_COLORS[(Math.random() * 3) | 0] });
    }
    for (var k = 0; k < 60; k++) stepFire(k * STEP);
  }

  function stepFire(t) {
    var x, y, src, v, r, nx, d;
    var last = (FH - 1) * W;
    for (x = 0; x < W; x++) {
      var n = 0.5 + 0.5 * Math.sin(x * 0.11 + t * 1.6) * Math.sin(x * 0.047 - t * 1.1);
      heat[last + x] = PAL_N - 1 - Math.round((1 - n) * 10);
    }
    for (y = 1; y < FH; y++) {
      for (x = 0; x < W; x++) {
        src = y * W + x; v = heat[src];
        if (v === 0) { heat[src - W] = 0; continue; }
        r = Math.random();
        nx = x + (r < 0.2 ? -1 : (r > 0.8 ? 1 : 0));
        if (nx < 0) nx = 0; else if (nx >= W) nx = W - 1;
        d = Math.random() < 0.42 ? 2 : 1;
        heat[(y - 1) * W + nx] = v > d ? v - d : 0;
      }
    }
  }

  function put(layer, x, y, s, col) {
    var buf = layer.buf, w = layer.w, h = layer.h;
    x = x | 0; y = y | 0;
    for (var j = 0; j < s; j++) {
      var yy = y + j;
      if (yy < 0 || yy >= h) continue;
      for (var i = 0; i < s; i++) {
        var xx = x + i;
        if (xx >= 0 && xx < w) buf[yy * w + xx] = col;
      }
    }
  }

  function drawBg(t, still) {
    bg.buf.fill(0);
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i];
      var a = Math.sin(L.ph + (still ? 0 : t) * 6.28 / L.per);
      a = a > 0 ? a * a * 0.55 : 0;
      if (a < 0.04) continue;
      var yy = still ? L.y : ((L.y - L.dy * t) % BH + BH) % BH;
      put(bg, L.x, yy, 1, rgba(L.c[0], L.c[1], L.c[2], a));
    }
    bg.ctx.putImageData(bg.img, 0, 0);
  }

  function drawFire(still) {
    var i, S, a;
    fire.buf.fill(0);
    var off = (FR - FH) * W;
    for (i = 0; i < heat.length; i++) {
      if (heat[i] > 0) fire.buf[off + i] = PAL[heat[i]];
    }
    if (!still) {
      for (i = 0; i < sparks.length; i++) {
        S = sparks[i];
        a = Math.min(1, (FR - S.y) / 14) * Math.min(1, S.y / (FR * 0.3)) * 0.95;
        if (a <= 0.03) continue;
        put(fire, S.x, S.y, S.s, rgba(S.c[0], S.c[1], S.c[2], a));
      }
    }
    fire.ctx.putImageData(fire.img, 0, 0);
  }

  function moveSparks(dt) {
    for (var i = 0; i < sparks.length; i++) {
      var S = sparks[i];
      S.y -= S.vy * dt;
      S.x += Math.sin(S.ph + clock * S.fr) * S.amp * dt;
      if (S.y < -3) sparks[i] = newSpark(false);
    }
  }

  function frame(ts) {
    if (!running) return;
    raf = window.requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.25, (ts - lastTs) / 1000);
    lastTs = ts;
    acc += dt;
    if (acc < STEP) return;
    var n = 0;
    while (acc >= STEP && n < 3) { acc -= STEP; clock += STEP; stepFire(clock); n++; }
    acc = 0;
    moveSparks(STEP * n);
    drawBg(clock, false);
    drawFire(false);
  }

  function drawStill() {
    drawBg(0, true);
    drawFire(true);
  }

  function stop() {
    running = false;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0; lastTs = 0; acc = 0;
  }
  function start() {
    if (!bg) return;
    stop();
    if (!bg.buf) setup();
    if (mq && mq.matches) { drawStill(); return; }
    running = true;
    raf = window.requestAnimationFrame(frame);
  }
  function sync() {
    if (root.getAttribute('data-theme') === 'ember' && !document.hidden) start();
    else stop();
  }

  function init() {
    if (bg || !document.body) return;
    bg = makeLayer('fire-canvas');
    fire = makeLayer('fire-end');
    if (!bg || !fire) { bg = null; fire = null; return; }
    document.body.insertBefore(bg.el, document.body.firstChild);
    document.body.appendChild(fire.el);
    setup();
    sync();
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    document.addEventListener('visibilitychange', sync);
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        var w = root.clientWidth || window.innerWidth;
        if (w === lastW && Math.abs(window.innerHeight - lastH) < 120) return;
        setup(); sync();
        if (mq && mq.matches) drawStill();
      }, 150);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
