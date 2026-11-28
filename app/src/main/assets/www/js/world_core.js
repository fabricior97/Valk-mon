/* Valkémon - núcleo do mundo (sem WebGL): layout da ilha + colisões + altura do chão.
 * Eixos: X leste-oeste, Y sul->norte (y=0 é a frente da ilha), Z para cima.
 * 1 unidade = 1 quadradinho (tile) do chão. Ilha de 24 x 15 quadradinhos.
 * Visual: pixel art em diorama (atlas) - ver world.js. Aqui só ficam dados e colisões.
 */
(function (root) {
  'use strict';

  var MAP = { w: 24, h: 15 };
  /* escala dos sprites: quadradinhos por pixel do atlas original */
  var SC = { bld: 0.0142, nat: 0.0115 };

  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function buildLayout() {
    var X = MAP.w, Y = MAP.h, grid = [], objs = [], solids = [], x, y;
    for (y = 0; y < Y; y++) { grid[y] = []; for (x = 0; x < X; x++) grid[y][x] = 'g'; }
    function rect(x0, y0, x1, y1, t) { for (var yy = y0; yy <= y1; yy++) for (var xx = x0; xx <= x1; xx++) grid[yy][xx] = t; }
    function cell(px, py) { var cx = Math.floor(px), cy = Math.floor(py); return (cy < 0 || cy >= Y || cx < 0 || cx >= X) ? null : grid[cy][cx]; }
    function solid(x0, y0, x1, y1) { solids.push({ x0: x0, y0: y0, x1: x1, y1: y1 }); }
    function obj(name, px, py, sc, shadow) { objs.push({ n: name, x: px, y: py, s: sc, sh: shadow || 0 }); }

    /* ---- chão: praça de pedra em cruz, terra batida ao norte, lago a oeste com deque ---- */
    rect(6, 8, 17, 9, 's'); rect(7, 5, 14, 7, 's'); rect(11, 0, 12, 4, 's');
    rect(11, 10, 12, 14, 'd'); rect(13, 1, 18, 1, 'd');
    rect(1, 9, 4, 9, 'w'); rect(0, 8, 5, 8, 'w'); rect(0, 7, 6, 7, 'w'); rect(0, 6, 6, 6, 'w');
    rect(0, 5, 6, 5, 'w'); rect(0, 4, 5, 4, 'w'); rect(3, 3, 5, 3, 'w'); rect(4, 2, 4, 2, 'w');
    rect(3, 5, 6, 6, 'p');                                   /* deque de madeira sobre a água */

    /* ---- prédios ---- */
    obj('centro', 7.8, 10.0, SC.bld, 1); solid(5.9, 10.0, 9.7, 12.3);
    obj('casa', 16.9, 10.0, SC.bld, 1); solid(15.0, 10.0, 18.8, 12.2);
    obj('mercado', 17.35, 2.0, SC.bld, 1); solid(15.6, 2.0, 19.1, 4.2);

    /* ---- objetos da praça ---- */
    obj('sign', 9.95, 10.25, SC.nat, 1); solid(9.5, 10.1, 10.4, 10.5);
    obj('mailbox', 14.35, 10.3, SC.nat, 1); solid(14.15, 10.15, 14.55, 10.45);
    obj('lamp', 10.3, 3.4, SC.nat, 1); solid(10.15, 3.3, 10.45, 3.55);
    obj('bench', 8.7, 2.5, SC.nat, 1); solid(8.15, 2.35, 9.25, 2.7);
    obj('terminal', 14.5, 2.6, SC.nat, 1); solid(14.25, 2.45, 14.75, 2.8);
    obj('bush1', 8.0, 4.5, SC.nat, 1); solid(7.75, 4.4, 8.25, 4.7);
    obj('bush2', 9.4, 4.35, SC.nat, 1); solid(9.15, 4.25, 9.65, 4.55);
    obj('pine1', 7.1, 2.7, SC.nat, 1); solid(6.9, 2.6, 7.3, 2.95);
    obj('bushR1', 14.2, 4.5, SC.nat, 1); solid(13.95, 4.4, 14.45, 4.7);
    obj('treeBig1', 1.6, 2.4, SC.nat, 1); solid(1.35, 2.3, 1.85, 2.65);
    obj('rocks', 2.3, 10.5, SC.nat * 0.9, 1); solid(1.9, 10.4, 2.7, 10.8);
    obj('rocks', 20.9, 6.8, SC.nat * 0.9, 1); solid(20.5, 6.7, 21.3, 7.1);
    obj('fbY', 7.0, 4.7, SC.nat, 0); obj('fbW', 7.8, 3.5, SC.nat, 0); obj('fbP', 2.7, 1.6, SC.nat, 0);
    obj('fbY2', 15.6, 1.7, SC.nat, 0); obj('fbP', 19.6, 1.4, SC.nat, 0); obj('fbW', 5.0, 9.8, SC.nat, 0);

    /* cercas brancas: frente do canteiro, Centro Valkémon e casa */
    var i, fx;
    for (i = 0; i < 4; i++) { fx = 4.9 + i * 1.7; obj('fenceH', fx, 1.1, SC.nat, 0); solid(fx - 0.85, 1.0, fx + 0.85, 1.25); }
    obj('fenceH', 4.9, 10.0, SC.nat, 0); solid(4.0, 9.95, 5.8, 10.2);
    for (i = 0; i < 5; i++) obj('post', 4.1, 10.6 + i * 0.6, SC.nat, 0);
    solid(3.95, 10.4, 4.25, 13.2);
    for (i = 0; i < 3; i++) obj('post', 10.15, 11.2 + i * 0.6, SC.nat, 0);
    solid(10.0, 11.0, 10.3, 12.7);
    for (i = 0; i < 5; i++) obj('post', 14.1, 10.6 + i * 0.6, SC.nat, 0);
    solid(13.95, 10.4, 14.25, 13.0);
    obj('fenceH', 18.9, 9.6, SC.nat, 0); obj('fenceH', 20.6, 9.6, SC.nat, 0); solid(18.0, 9.5, 21.5, 9.75);
    for (i = 0; i < 5; i++) obj('post', 21.3, 9.9 + i * 0.6, SC.nat, 0);
    solid(21.15, 9.8, 21.45, 12.5);

    /* portão ao norte (passável: dispara o aviso "Rota 1 em breve") */
    obj('gate', 12.0, 14.3, 0.0195, 0);

    /* ---- floresta que fecha a ilha ---- */
    var R = rng(2718), names = ['treeBig1', 'treeBig2', 'treeMid', 'pine1', 'pine2', 'treeBig2', 'pine1'];
    function inForest(px, py) {
      if (px < 4.4 && py >= 10.9) return true;                         /* noroeste */
      if (py >= 12.9 && !(px > 9.9 && px < 14.1)) return true;          /* norte (menos o portão) */
      if (px >= 21.9 && py >= 0.9) return true;                         /* leste */
      if (px >= 19.5 && py >= 11.6) return true;                        /* nordeste */
      return false;
    }
    function freeSpot(px, py, m) {
      for (var k = 0; k < solids.length; k++) {
        var b = solids[k];
        if (px > b.x0 - m && px < b.x1 + m && py > b.y0 - m * 0.5 && py < b.y1 + m * 1.2) return false;
      }
      return true;
    }
    var gx, gy, px, py, t;
    for (gy = 0.9; gy < 14.8; gy += 1.35) for (gx = 0.5; gx < 23.6; gx += 1.45) {
      px = gx + (R() - 0.5) * 0.7; py = gy + (R() - 0.5) * 0.6;
      if (!inForest(px, py) || cell(px, py) !== 'g' || !freeSpot(px, py, 0.5)) continue;
      t = names[Math.floor(R() * names.length)];
      obj(t, px, py, SC.nat * (0.92 + R() * 0.2), 1); solid(px - 0.22, py, px + 0.22, py + 0.3);
    }
    obj('treeBig2', 13.9, 13.3, SC.nat, 1); solid(13.68, 13.3, 14.12, 13.6);
    obj('pine2', 10.4, 13.4, SC.nat, 1); solid(10.2, 13.4, 10.6, 13.7);

    /* ---- flores e tufos de grama espalhados (sem colisão) ---- */
    var small = ['fPink', 'fWhite', 'fPink2', 'fWhite2', 'tuft1', 'tuft2', 'tuft3', 'tuft4', 'tall1', 'tall2', 'fPink', 'fWhite', 'fbY', 'fbP', 'fbW'];
    var tries = 0, placed = 0;
    while (placed < 95 && tries < 1500) {
      tries++;
      px = 0.7 + R() * 22.6; py = 0.7 + R() * 13.6;
      if (inForest(px, py) || !freeSpot(px, py, 0.55)) continue;
      var ok = true, dx, dy;
      for (dy = -1; dy <= 1 && ok; dy++) for (dx = -1; dx <= 1; dx++) { if (cell(px + dx * 0.9, py + dy * 0.9) !== 'g') { ok = false; break; } }
      if (!ok) continue;
      obj(small[Math.floor(R() * small.length)], px, py, SC.nat * (0.8 + R() * 0.3), 0); placed++;
    }
    return { grid: grid, objs: objs, solids: solids, spawn: { x: 12.0, y: 6.5 }, cell: cell };
  }

  /* ---------- colisões ---------- */
  function buildWorld() {
    var L = buildLayout();
    L.bounds = { x0: 0.35, y0: 0.45, x1: MAP.w - 0.35, y1: MAP.h - 0.25 };
    return L;
  }
  function circleHitsBox(x, y, r, b) {
    var cx = Math.max(b.x0, Math.min(x, b.x1)), cy = Math.max(b.y0, Math.min(y, b.y1));
    var dx = x - cx, dy = y - cy; return dx * dx + dy * dy < r * r;
  }
  function blocked(W, x, y, r) {
    var B = W.bounds; if (x < B.x0 || x > B.x1 || y < B.y0 || y > B.y1) return true;
    for (var i = 0; i < W.solids.length; i++) if (circleHitsBox(x, y, r, W.solids[i])) return true;
    var m = r * 0.6;                                        /* água: só dá para andar sobre o deque */
    if (W.cell(x - m, y - m) === 'w' || W.cell(x + m, y - m) === 'w' || W.cell(x - m, y + m) === 'w' || W.cell(x + m, y + m) === 'w') return true;
    return false;
  }
  /* move com deslize nas paredes (testa X e Y separados) */
  function move(W, pos, dx, dy, r) {
    var nx = pos.x + dx, ny = pos.y + dy;
    if (!blocked(W, nx, pos.y, r)) pos.x = nx;
    if (!blocked(W, pos.x, ny, r)) pos.y = ny;
    return pos;
  }
  function floorAt() { return 0; }

  var api = { MAP: MAP, SC: SC, buildWorld: buildWorld, blocked: blocked, move: move, floorAt: floorAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ValkCore = api;
})(typeof window !== 'undefined' ? window : this);
