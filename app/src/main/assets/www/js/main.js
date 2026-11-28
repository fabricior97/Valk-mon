/* Valkémon Sun and Moon - v0.1 - tela inicial
 * Toda a arte e' pixel art procedural (desenhada por codigo) em 320x180,
 * ampliada sem suavizacao. Nenhuma imagem externa e' usada.
 */
(function () {
  'use strict';

  var W = 320, H = 180, HOR = 86;
  var cv = document.getElementById('scene');
  var ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  /* ---------- utilitarios ---------- */
  function mk() { var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d'); x.imageSmoothingEnabled = false; return [c, x]; }
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function hex(h) { return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgb(a) { return 'rgb(' + (a[0] | 0) + ',' + (a[1] | 0) + ',' + (a[2] | 0) + ')'; }
  function rect(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(x | 0, y | 0, w | 0, h | 0); }

  function blob(c, cx, cy, r, col) {
    c.fillStyle = col;
    for (var dy = -r; dy <= r; dy++) {
      var w = Math.round(Math.sqrt(r * r - dy * dy));
      c.fillRect(Math.round(cx) - w, Math.round(cy) + dy, w * 2, 1);
    }
  }

  function poly(c, pts, col) {
    var n = pts.length, minY = 1e9, maxY = -1e9, i, y, k;
    for (i = 0; i < n; i++) { if (pts[i][1] < minY) minY = pts[i][1]; if (pts[i][1] > maxY) maxY = pts[i][1]; }
    for (y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      var yy = y + 0.5, xs = [];
      for (i = 0; i < n; i++) {
        var a = pts[i], b = pts[(i + 1) % n];
        if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) xs.push(a[0] + (yy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      xs.sort(function (p, q) { return p - q; });
      c.fillStyle = typeof col === 'function' ? col(y) : col;
      for (k = 0; k + 1 < xs.length; k += 2) {
        var x0 = Math.round(xs[k]), x1 = Math.round(xs[k + 1]);
        if (x1 > x0) c.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }

  function inPoly(px, py, pts) {
    var inside = false, n = pts.length;
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function sprite(c, rows, pal, x, y, s) {
    for (var j = 0; j < rows.length; j++)
      for (var i = 0; i < rows[j].length; i++) {
        var ch = rows[j][i];
        if (ch !== '.' && pal[ch]) { c.fillStyle = pal[ch]; c.fillRect(x + i * s, y + j * s, s, s); }
      }
  }

  /* ---------- ceu (dia a esquerda / noite a direita) ---------- */
  var B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function tOf(x, y) { return Math.max(0, Math.min(1, (x - (150 + (y - 40) * 0.06)) / 36)); }

  var skyP = mk(), sky = skyP[0], skyC = skyP[1];
  (function () {
    var img = skyC.createImageData(W, H), d = img.data;
    var dT = hex('#2a7fe0'), dB = hex('#9ad8ff'), nT = hex('#080f40'), nB = hex('#2c4fb0');
    for (var y = 0; y < H; y++) {
      var band = Math.floor(Math.min(y, HOR + 6) / 6) * 6, f = Math.min(1, band / (HOR + 4));
      var dc = mix(dT, dB, f), nc = mix(nT, nB, f);
      for (var x = 0; x < W; x++) {
        var night = tOf(x, y) * 16 > B4[(y & 3) * 4 + (x & 3)] + 0.5;
        var c = night ? nc : dc, o = (y * W + x) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
    skyC.putImageData(img, 0, 0);
  })();

  /* ---------- mar ---------- */
  var seaP = mk(), sea = seaP[0], seaC = seaP[1];
  (function () {
    var a = hex('#6ccaf4'), b = hex('#1b6ccb'), y;
    for (y = HOR; y < H; y += 1) {
      var f = (y - HOR) / (H - HOR), band = Math.floor(f * 14) / 14;
      rect(seaC, 0, y, W, 1, rgb(mix(a, b, band)));
    }
    rect(seaC, 0, HOR, W, 1, '#b9ecff');
    var r = rng(7);
    for (var i = 0; i < 90; i++) {
      var x = r() * W | 0, yy = HOR + 3 + (r() * (H - HOR - 4) | 0), w = 3 + (r() * 8 | 0);
      rect(seaC, x, yy, w, 1, 'rgba(255,255,255,.32)');
      rect(seaC, x + 2, yy + 1, w, 1, 'rgba(10,60,140,.22)');
    }
  })();

  /* ---------- paisagem ---------- */
  var landP = mk(), land = landP[0], L = landP[1];

  var LAND = [[135, 180], [150, 160], [175, 146], [195, 134], [215, 118], [260, 108], [320, 98], [320, 180]];
  var TOWN = { x: 198, y: 110, w: 118, h: 48 };

  function tree(c, x, y, r, pal) {
    blob(c, x, y + 1, r, pal[0]);
    blob(c, x - 1, y, r - 1, pal[1]);
    blob(c, x - 2, y - 1, Math.max(1, r - 3), pal[2]);
  }
  var PALS = [['#1c6428', '#2d8c38', '#59b94a'], ['#1f6e30', '#33973f', '#66c455'], ['#18582a', '#27803a', '#4cab4a']];

  function house(c, x, y, w, h, wall, roof) {
    rect(c, x, y, w, h, wall);
    rect(c, x + w - 2, y, 2, h, 'rgba(0,0,40,.18)');
    rect(c, x, y + h - 1, w, 1, 'rgba(0,0,40,.22)');
    poly(c, [[x - 1, y], [x + 2, y - 4], [x + w - 2, y - 4], [x + w + 1, y]], roof);
    rect(c, x + 2, y - 4, w - 4, 1, 'rgba(255,255,255,.35)');
    rect(c, x + 2, y + 3, 2, 2, '#5a92dc');
    if (w > 10) rect(c, x + w - 5, y + 3, 2, 2, '#5a92dc');
    rect(c, x + (w >> 1) - 1, y + h - 4, 2, 3, '#7a5430');
  }

  function drawLand() {
    var r = rng(21), i, x, y;

    /* colinas distantes (mar) */
    poly(L, [[58, HOR + 2], [74, HOR - 6], [92, HOR - 11], [112, HOR - 5], [132, HOR + 2]], '#3b9552');
    poly(L, [[74, HOR - 6], [92, HOR - 11], [96, HOR - 4], [84, HOR + 2], [58, HOR + 2]], '#52ad62');
    poly(L, [[100, HOR + 8], [128, HOR + 1], [158, HOR - 5], [176, HOR + 3], [176, HOR + 9]], '#2f8348');
    poly(L, [[128, HOR + 1], [158, HOR - 5], [150, HOR + 3], [120, HOR + 9]], '#48a05a');
    /* costa distante a direita */
    poly(L, [[160, 108], [185, 92], [205, 100], [230, 110]], '#4a8a78');

    /* montanha */
    poly(L, [[190, 110], [232, 84], [262, 64], [290, 82], [320, 70], [320, 112], [190, 112]], '#6a8aa0');
    poly(L, [[262, 64], [290, 82], [320, 70], [320, 112], [276, 112], [268, 90]], '#4d6a86');
    poly(L, [[232, 84], [262, 64], [250, 98], [236, 106], [212, 110]], '#7d9db2');
    for (i = 0; i < 16; i++) { /* estrias da rocha */
      var sx = 236 + i * 5, sy = 86 + (i % 3) * 5;
      rect(L, sx, sy, 1, 6 + (i % 4) * 3, 'rgba(30,50,80,.28)');
    }
    poly(L, [[262, 64], [246, 83], [252, 80], [257, 88], [263, 81], [269, 90], [275, 81], [282, 87], [276, 72]], '#f4f8ff');
    poly(L, [[262, 64], [269, 90], [275, 81], [282, 87], [276, 72]], '#c4d6ee');

    /* floresta (terreno) */
    poly(L, LAND, function (yy) { return yy < 120 ? '#3b9a40' : (yy < 150 ? '#2f8a3a' : '#277a34'); });
    /* arvores */
    var list = [];
    for (i = 0; i < 150; i++) {
      x = 130 + r() * 190; y = 100 + r() * 80;
      if (!inPoly(x, y, LAND)) continue;
      if (x > TOWN.x && x < TOWN.x + TOWN.w && y > TOWN.y && y < TOWN.y + TOWN.h) continue;
      list.push([x, y, 3 + (r() * 3 | 0), PALS[r() * 3 | 0]]);
    }
    list.sort(function (a, b) { return a[1] - b[1]; });
    for (i = 0; i < list.length; i++) tree(L, list[i][0], list[i][1], list[i][2], list[i][3]);

    /* cidade */
    poly(L, [[200, 126], [262, 122], [314, 120], [314, 158], [204, 158]], '#69b84e');
    poly(L, [[204, 150], [314, 146], [314, 158], [204, 158]], '#e0cc9a');
    house(L, 206, 130, 16, 12, '#f6ece4', '#c04252');
    house(L, 288, 124, 18, 14, '#ece0d0', '#b25a4a');
    house(L, 212, 114, 11, 9, '#e8f0fa', '#4a6ac8');
    house(L, 292, 110, 11, 9, '#f6ece4', '#c04252');
    house(L, 208, 144, 14, 10, '#e0e8f8', '#4468c4');
    house(L, 294, 140, 16, 10, '#f6f0e2', '#4f72d2');
    house(L, 276, 132, 11, 8, '#f6ece4', '#4468c4');
    /* torre */
    rect(L, 253, 88, 6, 40, '#eaf0f9'); rect(L, 257, 88, 2, 40, '#b8c6de');
    for (i = 0; i < 4; i++) rect(L, 253, 92 + i * 9, 6, 2, '#3c78d0');
    poly(L, [[241, 110], [246, 105], [266, 105], [271, 110], [266, 115], [246, 115]], '#f6f9ff');
    rect(L, 241, 110, 30, 1, '#3c78d0');
    poly(L, [[248, 101], [251, 98], [261, 98], [264, 101], [261, 104], [251, 104]], '#f6f9ff');
    rect(L, 248, 101, 16, 1, '#3c78d0');
    rect(L, 255, 80, 2, 10, '#cfd8e8'); blob(L, 256, 79, 2, '#ff5a5a');
    /* centro (predio principal) */
    rect(L, 232, 130, 38, 17, '#f8f8ff'); rect(L, 266, 130, 4, 17, '#c6d0e4');
    poly(L, [[228, 131], [236, 122], [266, 122], [274, 131]], '#d83a3a');
    poly(L, [[236, 122], [240, 118], [262, 118], [266, 122]], '#b02828');
    rect(L, 236, 122, 30, 1, '#ff8a8a');
    poly(L, [[251, 123], [254, 127], [251, 131], [248, 127]], '#ffd23c');
    rect(L, 235, 135, 4, 5, '#58a0f0'); rect(L, 243, 135, 4, 5, '#58a0f0');
    rect(L, 255, 135, 4, 5, '#58a0f0'); rect(L, 263, 135, 4, 5, '#58a0f0');
    rect(L, 249, 138, 6, 9, '#3a62c8');
    /* arvores na frente da cidade */
    for (i = 0; i < 9; i++) tree(L, 204 + i * 13 + (i % 2) * 3, 160 + (i % 3) * 3, 4 + (i % 2), PALS[i % 3]);
    for (i = 0; i < 5; i++) tree(L, 160 + i * 9, 166 + (i % 2) * 4, 5, PALS[(i + 1) % 3]);

    /* cachoeira */
    poly(L, [[268, 152], [320, 146], [320, 180], [262, 180]], '#7b6a58');
    rect(L, 276, 153, 13, 27, '#8fd0ff');
    for (i = 0; i < 6; i++) rect(L, 277 + i * 2, 153, 1, 27, '#d8f2ff');
    rect(L, 274, 177, 17, 3, '#e8f8ff');

    /* morro distante a esquerda, com arvores */
    poly(L, [[0, 94], [16, 90], [36, 99], [50, 113], [62, 130], [70, 148], [0, 148]], '#3c9a42');
    poly(L, [[0, 94], [16, 90], [24, 100], [0, 112]], '#57b64d');
    for (i = 0; i < 22; i++) {
      x = r() * 62; y = 100 + r() * 46;
      if (inPoly(x, y, [[0, 94], [16, 90], [36, 99], [50, 113], [62, 130], [70, 148], [0, 148]])) tree(L, x, y, 3 + (r() * 3 | 0), PALS[i % 3]);
    }

    /* ponta de terra com praia */
    poly(L, [[70, 146], [96, 142], [126, 144], [118, 150], [80, 152]], '#e8d6a8');

    /* penhasco da frente */
    poly(L, [[0, 140], [30, 141], [60, 146], [88, 148], [98, 157], [101, 180], [0, 180]], '#5fc040');
    poly(L, [[0, 140], [30, 141], [60, 146], [88, 148], [98, 157], [94, 156], [60, 150], [30, 146], [0, 145]], '#86dc5a');
    poly(L, [[26, 160], [60, 158], [92, 158], [101, 164], [101, 180], [38, 180]], '#9a6a38');
    rect(L, 26, 158, 70, 2, '#c8a060');
    for (i = 0; i < 18; i++) rect(L, 30 + (r() * 68 | 0), 162 + (r() * 14 | 0), 1, 4 + (r() * 6 | 0), '#74502a');
    for (i = 0; i < 40; i++) rect(L, r() * 28 | 0, 148 + (r() * 30 | 0), 1, 2, '#3f9a2c');
    /* flores */
    var fl = [[6, 162, '#ffb0c8'], [12, 168, '#ffd84a'], [18, 158, '#ffb0c8'], [3, 174, '#ffd84a'], [22, 172, '#ff9a5a']];
    for (i = 0; i < fl.length; i++) { rect(L, fl[i][0], fl[i][1], 3, 3, fl[i][2]); rect(L, fl[i][0] + 1, fl[i][1] + 1, 1, 1, '#fff6c0'); rect(L, fl[i][0] + 1, fl[i][1] + 3, 1, 3, '#2f8a2c'); }

    /* treinador (de costas) */
    var P = { k: '#1c1a24', R: '#a81c20', r: '#e03030', s: '#f2b88e', S: '#d09870', d: '#2a2a36', e: '#c42828', g: '#6a7484', G: '#3e4552', w: '#ffffff', p: '#33363e', x: '#d02828' };
    sprite(L, [
      '....RRRRRR....', '...RrrrrrrR...', '..RrrrrrrrrR..', '..RrrrrrrrrR..', '..RRRRRRRRRR..',
      '..kkkkkkkkkk..', '..kkkkkkkkkk..', '...kkkkkkkk...', '....ssssss....', '..eeddddddee..',
      '.sedggggggdes.', '.ssdggwwggdss.', '.ssdggwwggdss.', '.SsdggggggdsS.', '..SdGGGGGGdS..',
      '...dGGGGGGd...', '....pppppp....', '....pppppp....', '....pp..pp....', '....ss..ss....',
      '....ww..ww....', '....ww..ww....', '...xxx..xxx...', '..xxxx..xxxx..'
    ], P, 22, 100, 2);
    /* criatura companheira (original) */
    var Q = { k: '#3a2418', o: '#f0a030', O: '#c87818', f: '#ff5a20', y: '#ffd848' };
    sprite(L, [
      '.kk......kk....', '.koo....ook..f.', '.oooooooooo.fy.', 'oooooooooooo.f.', 'ooooooooooooyf.',
      'oooOooooOoooof.', 'ooooooooooooff.', '.OOOOOOOOOO....', '..OO......OO...'
    ], Q, 70, 130, 2);
  }
  drawLand();

  /* escurece a metade "noite" da paisagem e do mar */
  function tint(c) {
    c.globalCompositeOperation = 'source-atop';
    var g = c.createLinearGradient(150, 0, 270, 0);
    g.addColorStop(0, 'rgba(8,16,70,0)');
    g.addColorStop(1, 'rgba(8,16,70,.55)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
  }
  tint(L); tint(seaC);

  /* pontos de brilho na agua (so onde nao ha terra) */
  var landData = L.getImageData(0, 0, W, H).data, sparks = [];
  (function () {
    var r = rng(99);
    while (sparks.length < 46) {
      var x = r() * W | 0, y = HOR + 3 + (r() * (H - HOR - 6) | 0);
      if (landData[(y * W + x) * 4 + 3] === 0) sparks.push([x, y, r() * 6.28]);
    }
  })();

  /* ---------- elementos animados ---------- */
  var stars = (function () {
    var r = rng(5), s = [];
    for (var i = 0; i < 46; i++) s.push([176 + r() * 142 | 0, 3 + r() * 76 | 0, r() * 6.28, i % 6 === 0]);
    return s;
  })();
  var clouds = [
    { x: 8, y: 22, s: 1.0, v: .05 }, { x: 62, y: 10, s: .8, v: .04 }, { x: 118, y: 6, s: .7, v: .03 },
    { x: 140, y: 38, s: .8, v: .04 }, { x: 14, y: 62, s: .9, v: .035 }, { x: 92, y: 64, s: .6, v: .03 },
    { x: 205, y: 14, s: .8, v: .03 }, { x: 296, y: 56, s: 1.0, v: .04 }, { x: 236, y: 34, s: .7, v: .03 }, { x: 182, y: 56, s: .7, v: .035 }
  ];

  function drawCloud(c, cl, frame) {
    var x = ((cl.x + frame * cl.v * 3) % (W + 70)) - 35, y = cl.y, s = cl.s;
    var night = tOf(x, y) > 0.5;
    var col = night ? '#b5a6ee' : '#ffffff', sh = night ? '#6a58b8' : '#b9dcff';
    var parts = [[0, 0, 7], [9, -3, 9], [20, -1, 8], [29, 2, 6], [-8, 3, 5]];
    var p, i;
    for (i = 0; i < parts.length; i++) { p = parts[i]; blob(c, x + p[0] * s, y + 3 * s + p[1] * s, Math.max(2, p[2] * s), sh); }
    for (i = 0; i < parts.length; i++) { p = parts[i]; blob(c, x + p[0] * s, y + p[1] * s, Math.max(2, p[2] * s), col); }
    rect(c, x - 14 * s, y + 8 * s, 50 * s, 4 * s, 'rgba(0,0,0,0)');
  }

  function drawStars(c, frame) {
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i], tw = Math.sin(frame * 0.35 + s[2]);
      if (tOf(s[0], s[1]) < 0.75) continue;
      if (Math.abs(s[0] - 291) < 22 && Math.abs(s[1] - 24) < 22) continue;
      var col = tw > 0.2 ? '#ffffff' : '#9fb6ff';
      if (s[3]) {
        var big = tw > -0.4 ? 2 : 1;
        rect(c, s[0] - big, s[1], big * 2 + 1, 1, col); rect(c, s[0], s[1] - big, 1, big * 2 + 1, col);
        if (tw > 0.6) rect(c, s[0], s[1], 1, 1, '#fff6a8');
      } else rect(c, s[0], s[1], 1, 1, col);
    }
  }

  function drawSun(c, frame) {
    var cx = 35, cy = 29, i, n = 14, a0 = frame * 0.012;
    for (i = 0; i < n; i++) {
      var a = a0 + i * Math.PI * 2 / n, a1 = a - 0.16, a2 = a + 0.16, rt = (i % 2 ? 19 : 23);
      poly(c, [[cx + Math.cos(a1) * 13, cy + Math.sin(a1) * 13], [cx + Math.cos(a) * rt, cy + Math.sin(a) * rt], [cx + Math.cos(a2) * 13, cy + Math.sin(a2) * 13]], '#ffb52e');
    }
    blob(c, cx, cy, 14, '#f59a1c'); blob(c, cx, cy, 13, '#ffd23c');
    blob(c, cx, cy, 10, '#ffe770'); blob(c, cx - 3, cy - 3, 5, '#fff6b8');
  }

  function drawMoon(c) {
    var cx = 291, cy = 24;
    c.globalAlpha = .22; blob(c, cx, cy, 21, '#a8c0ff'); c.globalAlpha = .18; blob(c, cx, cy, 25, '#a8c0ff'); c.globalAlpha = 1;
    blob(c, cx, cy, 15, '#aab8dc'); blob(c, cx - 1, cy - 1, 14, '#eef3ff');
    blob(c, cx - 5, cy - 6, 3, '#b8c4e2'); blob(c, cx + 5, cy + 2, 4, '#b8c4e2'); blob(c, cx - 3, cy + 7, 2, '#b8c4e2'); blob(c, cx + 6, cy - 8, 2, '#b8c4e2');
    blob(c, cx + 8, cy + 6, 5, 'rgba(120,140,200,.35)');
  }

  var frame = 0, last = 0;
  function render() {
    ctx.drawImage(sky, 0, 0);
    drawStars(ctx, frame);
    var i;
    for (i = 0; i < clouds.length; i++) drawCloud(ctx, clouds[i], frame);
    drawSun(ctx, frame); drawMoon(ctx);
    ctx.drawImage(sea, 0, 0);
    for (i = 0; i < sparks.length; i++) {
      var sp = sparks[i], v = Math.sin(frame * 0.4 + sp[2]);
      if (v > 0.55) { rect(ctx, sp[0], sp[1], 3, 1, 'rgba(255,255,255,.85)'); }
      else if (v > 0.2) { rect(ctx, sp[0], sp[1], 1, 1, 'rgba(255,255,255,.7)'); }
    }
    ctx.drawImage(land, 0, 0);
  }
  function loop(ts) {
    if (ts - last >= 90) { last = ts; frame++; render(); }
    requestAnimationFrame(loop);
  }
  render();
  requestAnimationFrame(loop);

  /* ---------- escala da interface ---------- */
  function fit() {
    document.documentElement.style.setProperty('--u', Math.min(window.innerWidth / 100, window.innerHeight / 56.25) + 'px');
  }
  window.addEventListener('resize', fit); fit();

  /* ---------- dialogo (maquina de escrever) ---------- */
  var dtext = document.getElementById('dtext'), caret = document.getElementById('caret'), dTimer = null;
  function say(msg) {
    clearTimeout(dTimer); dtext.textContent = ''; caret.className = '';
    var i = 0;
    (function step() {
      dtext.textContent = msg.slice(0, ++i);
      if (i < msg.length) dTimer = setTimeout(step, 28); else caret.className = 'on';
    })();
  }
  say('Bem-vindo ao mundo de Valkémon!');

  /* ---------- menu: toque / deslizar deixa a opcao azul ---------- */
  var menu = document.getElementById('menu');
  var items = Array.prototype.slice.call(menu.querySelectorAll('li'));
  var cur = 0, pressed = false;

  function setSel(i, blue) {
    for (var k = 0; k < items.length; k++) {
      items[k].classList.toggle('sel', k === i);
      items[k].classList.toggle('blue', blue && k === i);
    }
    cur = i;
  }
  function idxAt(x, y) {
    var el = document.elementFromPoint(x, y);
    var li = el && el.closest ? el.closest('#menu li') : null;
    return li ? items.indexOf(li) : -1;
  }
  function activate(i) {
    var act = items[i].getAttribute('data-act');
    if (act === 'play') say('Em breve: sua aventura em Valkémon começa aqui!');
    else if (act === 'options') say('Opções: som, velocidade do texto e controles (em breve).');
    else {
      say('Até a próxima, treinador!');
      setTimeout(function () { if (window.Android && window.Android.exit) window.Android.exit(); }, 1100);
    }
  }

  menu.addEventListener('pointerdown', function (e) {
    var i = idxAt(e.clientX, e.clientY); if (i < 0) return;
    pressed = true; try { menu.setPointerCapture(e.pointerId); } catch (_) {}
    setSel(i, true); e.preventDefault();
  });
  menu.addEventListener('pointermove', function (e) {
    var i = idxAt(e.clientX, e.clientY);
    if (pressed) { if (i >= 0 && i !== cur) setSel(i, true); }
    else if (e.pointerType === 'mouse' && i >= 0 && i !== cur) setSel(i, true);
  });
  menu.addEventListener('pointerup', function (e) {
    if (!pressed) return; pressed = false;
    var i = idxAt(e.clientX, e.clientY);
    if (i >= 0) { setSel(i, true); activate(i); }
  });
  menu.addEventListener('pointercancel', function () { pressed = false; });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { setSel((cur + 1) % items.length, true); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { setSel((cur + items.length - 1) % items.length, true); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === ' ') { setSel(cur, true); activate(cur); e.preventDefault(); }
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  setSel(0, false);
})();
