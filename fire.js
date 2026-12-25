/* Огни «Жара» (T-17): пиксельный огонь снизу экрана, летящие искры и мерцающие огоньки на фоне.
   Один холст на весь экран позади содержимого: сетка в 4 CSS-пикселя, масштаб без сглаживания.
   Только в теме ember; в других темах холст скрыт (CSS) и цикл не идёт. При prefers-reduced-motion
   рисуется один неподвижный кадр. Холст декоративный: pointer-events: none, aria-hidden.
   Холст прижат к низу окна (bottom: 0), его высота в CSS задаётся в пикселях равной высоте картинки,
   поэтому при сворачивании панелей браузера на телефоне огонь не растягивается.
   Картинка делается по большему из высоты окна и высоты экрана, чтобы после сворачивания панелей
   фон не обрывался сверху.
   Внизу лежит слой углей (BED рядов): на iPhone с Safari 26 нижняя панель плавающая, при её сворачивании
   нижний край окна сдвигается примерно на 40 px, а Safari красит область панели в цвет низа холста.
   Угли тёмные и почти непрозрачные: сдвиг выглядит как колебание жара, а светлый текст над ними читается. */
(function () {
  'use strict';
  var root = document.documentElement;
  var CELL = 4;
  var STEP = 1 / 20;
  var FH = 24;
  var BED = 10;
  var PAL_N = 28;
  var MAX_SCREEN_H = 1200;
  var little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var canvas = null, ctx = null, img = null, buf = null;
  var W = 0, H = 0, heat = null, sparks = [], lights = [];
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

  function newSpark(initial) {
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : H - BED + rnd(0, 8),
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
    H = Math.ceil(h / CELL);
    lastW = w; lastH = inner;
    canvas.width = W; canvas.height = H;
    canvas.style.height = (H * CELL) + 'px';
    img = ctx.createImageData(W, H);
    buf = new Uint32Array(img.data.buffer);
    heat = new Uint8Array(W * FH);
    var ns = Math.max(18, Math.min(60, Math.round(W * H / 2500)));
    var nl = Math.max(24, Math.min(80, Math.round(W * H / 1800)));
    sparks = [];
    for (var i = 0; i < ns; i++) sparks.push(newSpark(true));
    lights = [];
    for (var j = 0; j < nl; j++) {
      lights.push({ x: Math.random() * W, y: Math.random() * H, per: rnd(3, 8), ph: rnd(0, 6.28),
                    dy: rnd(0.4, 1.4), c: SPARK_COLORS[(Math.random() * 3) | 0] });
    }
    for (var k = 0; k < 50; k++) stepFire(k * STEP);
  }

  function stepFire(t) {
    var x, y, src, v, r, nx, d;
    var last = (FH - 1) * W;
    for (x = 0; x < W; x++) {
      var n = 0.5 + 0.5 * Math.sin(x * 0.11 + t * 1.6) * Math.sin(x * 0.047 - t * 1.1);
      heat[last + x] = PAL_N - 1 - Math.round((1 - n) * 7);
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

  function put(x, y, s, col) {
    x = x | 0; y = y | 0;
    for (var j = 0; j < s; j++) {
      var yy = y + j;
      if (yy < 0 || yy >= H) continue;
      for (var i = 0; i < s; i++) {
        var xx = x + i;
        if (xx >= 0 && xx < W) buf[yy * W + xx] = col;
      }
    }
  }

  function bedPixel(x, r, t) {
    var k = r / (BED - 1);
    var cr = 120 - 80 * k, cg = 38 - 26 * k, cb = 10 - 3 * k;
    var n = Math.sin(x * 12.9898 + r * 78.233 + Math.floor(t * 3) * 3.7) * 43758.5453;
    n -= Math.floor(n);
    if (n > 0.9) {
      var g = (n - 0.9) * 10, s = 1 - k * 0.5;
      cr += 28 * g * s; cg += 12 * g * s; cb += 2 * g;
    }
    return rgba(Math.round(cr), Math.round(cg), Math.round(cb), 0.96);
  }

  function draw(t, still) {
    buf.fill(0);
    var i, x, r, L, S, a, col;
    for (i = 0; i < lights.length; i++) {
      L = lights[i];
      a = Math.sin(L.ph + (still ? 0 : t) * 6.28 / L.per);
      a = a > 0 ? a * a * 0.55 : 0;
      if (a < 0.04) continue;
      var yy = still ? L.y : ((L.y - L.dy * t) % H + H) % H;
      put(L.x, yy, 1, rgba(L.c[0], L.c[1], L.c[2], a));
    }
    for (r = 0; r < BED; r++) {
      var rowOff = (H - BED + r) * W;
      for (x = 0; x < W; x++) buf[rowOff + x] = bedPixel(x, r, still ? 0 : t);
    }
    var off = (H - FH - BED) * W;
    for (i = 0; i < heat.length; i++) {
      if (heat[i] > 0) buf[off + i] = PAL[heat[i]];
    }
    if (!still) {
      for (i = 0; i < sparks.length; i++) {
        S = sparks[i];
        a = Math.min(1, (H - S.y) / 14) * Math.min(1, S.y / (H * 0.3)) * 0.95;
        if (a <= 0.03) continue;
        put(S.x, S.y, S.s, rgba(S.c[0], S.c[1], S.c[2], a));
      }
    }
    ctx.putImageData(img, 0, 0);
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
    draw(clock, false);
  }

  function stop() {
    running = false;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0; lastTs = 0; acc = 0;
  }
  function start() {
    if (!canvas) return;
    stop();
    if (!buf) setup();
    if (mq && mq.matches) { draw(0, true); return; }
    running = true;
    raf = window.requestAnimationFrame(frame);
  }
  function sync() {
    if (root.getAttribute('data-theme') === 'ember' && !document.hidden) start();
    else stop();
  }

  function init() {
    if (canvas || !document.body) return;
    canvas = document.createElement('canvas');
    canvas.className = 'fire-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');
    if (!ctx) { canvas = null; return; }
    document.body.insertBefore(canvas, document.body.firstChild);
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
        if (mq && mq.matches) draw(0, true);
      }, 150);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
