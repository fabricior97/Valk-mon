/* Valkémon - mundo explorável em 2D (canvas 2D).
 * Dois modos:
 *  - "ilha": o diorama pixel art montado pelo código (world_core.js + atlas), câmera inclinada.
 *  - "mapa": mapas feitos no editor (window.VALK_MAPS, arquivos em assets/www/maps/*.js):
 *            a imagem do mapa é o chão, a grade dá colisão / mato / entradas / início.
 * Entradas (portas) trocam de mapa pelo nome. "ilha" volta para a ilha. O portão norte da ilha
 * leva ao mapa "rota1" (ou ao primeiro mapa que existir). Se existir um mapa "inicio", o jogo começa nele.
 */
(function () {
  'use strict';
  var C = window.ValkCore;

  /* ---------- parametros ---------- */
  /* viewW = quantos quadradinhos cabem na largura da tela (maior = mapa mais inteiro, personagem menor) */
  var CAM = { pitchDeg: 50, follow: 5, viewW: 22, viewWPortrait: 13, mapViewW: 15, mapViewWPortrait: 9 };
  var PLAYER = { r: 0.2, walk: 2.3, run: 4.1, hh: 1.0 };
  var BG = '#0f121c';
  var ISLAND_DEPTH = 1.0, SHORE_DEPTH = 0.35, WATER_DROP = 0.3;
  var CELL = { w: 112, h: 160 };
  var FR = {
    idle_front: [0, 0], idle_back: [1, 0], idle_side: [3, 0], walk_front: [4, 0], walk_back: [0, 1],
    walk_s1: [1, 1], walk_s2: [2, 1], walk_s3: [3, 1], run_front: [4, 1], run_back: [0, 2], run_sa: [1, 2], run_sb: [2, 2]
  };
  var PITCH = CAM.pitchDeg * Math.PI / 180, SIN = Math.sin(PITCH), COS = Math.cos(PITCH);
  var GRASS = ['gA', 'gA', 'gA', 'gC', 'gA', 'gD', 'gA', 'gC'], STONE = ['st1', 'st2', 'st3', 'st1', 'st2'];
  var BUILD = { centro: 1, casa: 1, mercado: 1 };
  var DECOR = /^(fb[A-Z]|fPink|fWhite|tuft|tall)/;

  var root, cv, ctx, started = false, loaded = false, running = false, raf = 0, lastT = 0;
  var W, atlasImg, sprImg, shadowImg, V = null;
  var player = { x: 0, y: 0, z: 0, dir: 'front', moving: false, run: false, t: 0 };
  var cam = { x: 0, y: 0 }, keys = {}, stick = { x: 0, y: 0, id: null, cx: 0, cy: 0 }, toastT = 0;

  /* estado dos mapas do editor */
  var MAPS = {}, mode = 'ilha', CM = null, tr = null, warpLock = false, grassAcc = 0, encCool = 0;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(x, y) { return (((x * 73856093) ^ (y * 19349663)) >>> 0); }
  function loadImg(src) {
    return new Promise(function (ok, err) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { err(new Error('imagem')); }; i.src = src; });
  }
  function mkCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function smooth(g) { g.imageSmoothingEnabled = true; try { g.imageSmoothingQuality = 'high'; } catch (_) {} }

  function makeShadow() {
    var c = mkCanvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,13,0.38)'); gr.addColorStop(0.35, 'rgba(0,0,13,0.38)'); gr.addColorStop(1, 'rgba(0,0,13,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
  }

  /* =====================================================================
     MODO ILHA (diorama): chão pré-desenhado + objetos ordenados por y
     ===================================================================== */
  function buildView(TW) {
    var R = window.VALK_ATLAS_RECTS, g = W.grid, X = g[0].length, Y = g.length, x, y;
    var TH = Math.max(1, Math.round(TW * SIN));
    var v = { TW: TW, TH: TH, X: X, Y: Y, pad: TH, water: [], dyn: [],
      depth: Math.max(2, Math.round(ISLAND_DEPTH * COS * TW)), shore: Math.max(2, Math.round(SHORE_DEPTH * COS * TW)),
      drop: Math.round(WATER_DROP * COS * TW) };
    var lc = mkCanvas(X * TW, v.pad + Y * TH + v.depth + 2), g2 = lc.getContext('2d');
    smooth(g2);
    function rowTop(yy) { return v.pad + (Y - 1 - yy) * TH; }
    function tile(r, dx, dy, dw, dh) { g2.drawImage(atlasImg, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, dx, dy, dw, dh); }
    function land(t) { return t !== 'w' && t !== 'p'; }
    function tileFor(t, cx, cy) {
      var h = hash(cx, cy);
      if (t === 'g') return GRASS[h % GRASS.length];
      if (t === 's') return STONE[h % STONE.length];
      if (t === 'd') return (h % 12 === 0) ? 'dirtP' : (h % 3 === 0 ? 'dirtB' : 'dirt');
      return 'plank';
    }
    for (y = 0; y < Y; y++) for (x = 0; x < X; x++) {
      var t = g[y][x];
      if (t === 'w' || t === 'p') v.water.push(x, y);
      if (t === 'w') continue;
      tile(R[tileFor(t, x, y)], x * TW, rowTop(y), TW, TH);
    }
    var cr = R.cliff;
    for (y = 0; y < Y; y++) for (x = 0; x < X; x++) {
      if (!land(g[y][x])) continue;
      var out = (y === 0);
      if (!out && g[y - 1][x] !== 'w') continue;
      var hp = out ? v.depth : v.shore, srcH = out ? cr.h : cr.h * 0.5, top = rowTop(y) + TH;
      g2.drawImage(atlasImg, cr.x + 0.5, cr.y + 0.5, cr.w - 1, srcH - 1, x * TW, top, TW, hp);
      g2.fillStyle = 'rgba(6,6,16,0.12)'; g2.fillRect(x * TW, top, TW, hp);
    }
    W.objs.forEach(function (o) {
      var r = R[o.n]; if (!r || !o.sh) return;
      var sw = (r.sw || r.w) * o.s, rx, ry, cy;
      if (BUILD[o.n]) { rx = sw * 0.5; ry = 0.55; cy = o.y + 0.25; }
      else if (/^(tree|pine)/.test(o.n)) { rx = sw * 0.36; ry = rx * 0.5; cy = o.y + 0.1; }
      else { rx = sw * 0.55; ry = Math.max(0.12, rx * 0.5); cy = o.y + 0.05; }
      g2.drawImage(shadowImg, (o.x - rx) * TW, v.pad + (Y - cy - ry) * TH, 2 * rx * TW, 2 * ry * TH);
    });
    W.objs.forEach(function (o) {
      var r = R[o.n]; if (!r) return;
      var dw = (r.sw || r.w) * o.s * TW, dh = (r.sh || r.h) * o.s * TW;
      if (DECOR.test(o.n)) { g2.drawImage(atlasImg, r.x, r.y, r.w, r.h, o.x * TW - dw / 2, v.pad + (Y - o.y) * TH - dh, dw, dh); return; }
      v.dyn.push({ r: r, x: o.x, y: o.y, dw: Math.max(1, Math.round(dw)), dh: Math.max(1, Math.round(dh)) });
    });
    v.dyn.sort(function (a, b) { return b.y - a.y; });
    v.layer = lc;
    var wr = R.water, wc = mkCanvas(2 * TW, 2 * TH), wg = wc.getContext('2d');
    smooth(wg); wg.drawImage(atlasImg, wr.x + 0.5, wr.y + 0.5, wr.w - 1, wr.h - 1, 0, 0, 2 * TW, 2 * TH);
    v.pat = ctx.createPattern(wc, 'repeat'); v.wpw = 2 * TW; v.wph = 2 * TH;
    return v;
  }
  function targetTW() {
    var w = cv.width, h = cv.height, tw;
    if (w >= h) tw = Math.min(w / CAM.viewW, h / (11 * SIN)); else tw = w / CAM.viewWPortrait;
    return Math.max(16, Math.round(tw));
  }
  function ensureView() { var tw = targetTW(); if (!V || V.TW !== tw) V = buildView(tw); }

  /* =====================================================================
     MAPAS DO EDITOR (window.VALK_MAPS)
     Tipos da grade: 0 livre, 1 bloqueado, 2 mato, 3 água (bloqueia), 4 entrada.
     Linha 0 da grade = topo da imagem; no modo mapa o eixo Y cresce para BAIXO (igual à imagem).
     ===================================================================== */
  var TYPE_CHARS = '.#mae';
  function mkey(s) {
    s = String(s == null ? '' : s);
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  }
  /* aceita "nome,min,max" ou {nome|name, min|nivelMin, max|nivelMax, rate|chance} */
  function parseMon(e, rate) {
    var n, a, b, r = rate || 1, p;
    if (typeof e === 'string') { p = e.split(','); n = p[0].trim(); a = parseInt(p[1], 10); b = parseInt(p[2], 10); }
    else if (e && typeof e === 'object') {
      n = e.nome || e.name || e.n || '';
      a = parseInt(e.min != null ? e.min : (e.nivelMin != null ? e.nivelMin : e.minimo), 10);
      b = parseInt(e.max != null ? e.max : (e.nivelMax != null ? e.nivelMax : e.maximo), 10);
      if (e.rate != null) r = +e.rate; else if (e.chance != null) r = +e.chance;
    } else return null;
    if (!n) return null;
    if (!(a >= 1)) a = 5; if (!(b >= a)) b = a;
    return { n: n, min: a, max: b, rate: r > 0 ? r : 1 };
  }
  function normMap(key, raw) {
    if (!raw) return null;
    var m = { key: key, name: raw.nome || raw.name || key, warps: {}, spawn: null, zones: {}, taxa: 10, src: null }, x, y, i, c;
    if (raw.formato === 'valkmap') {                      /* editor do repositório (v0.7) */
      m.w = raw.largura | 0; m.h = raw.altura | 0; m.src = raw.imagemDados;
      if (m.w < 1 || m.h < 1) return null;
      m.types = new Uint8Array(m.w * m.h); m.zid = new Uint8Array(m.w * m.h);
      for (y = 0; y < m.h; y++) for (x = 0; x < m.w; x++) {
        c = TYPE_CHARS.indexOf(((raw.grade || [])[y] || '').charAt(x)); if (c < 0) c = 0;
        m.types[y * m.w + x] = c; if (c === 2) m.zid[y * m.w + x] = 1;
      }
      m.zones[1] = { list: ((raw.mato && raw.mato.valkemon) || []).map(function (e) { return parseMon(e, 1); }).filter(Boolean) };
      m.taxa = raw.mato && raw.mato.taxa != null ? +raw.mato.taxa : 10;
      (raw.entradas || []).forEach(function (e) {
        m.warps[e.x + ',' + e.y] = { to: e.destino || '', tx: e.dx, ty: e.dy };
        if (e.x >= 0 && e.y >= 0 && e.x < m.w && e.y < m.h) m.types[e.y * m.w + e.x] = 4;
      });
      m.spawn = raw.inicio || null;
    } else if (raw.format === 'valkmap-game') {          /* editor MapEdit */
      m.w = raw.width | 0; m.h = raw.height | 0; m.src = raw.png;
      if (m.w < 1 || m.h < 1) return null;
      m.types = new Uint8Array(m.w * m.h); m.zid = new Uint8Array(m.w * m.h);
      for (y = 0; y < m.h; y++) for (x = 0; x < m.w; x++) {
        i = y * m.w + x;
        if (parseInt(((raw.block || [])[y] || '').charAt(x) || '0', 36) > 0) m.types[i] = 1;
        c = parseInt(((raw.grass || [])[y] || '').charAt(x) || '0', 36) || 0;
        if (c > 0) { m.zid[i] = c; if (!m.types[i]) m.types[i] = 2; }
      }
      (raw.zones || []).forEach(function (z) {
        m.zones[z.id] = { list: (z.encounters || []).map(function (e) { return parseMon(e, e.rate); }).filter(Boolean) };
      });
      m.taxa = 12;
      (raw.warps || []).forEach(function (e) {
        m.warps[e.x + ',' + e.y] = { to: e.to || '', tx: e.tx, ty: e.ty };
        if (e.x >= 0 && e.y >= 0 && e.x < m.w && e.y < m.h) m.types[e.y * m.w + e.x] = 4;
      });
      m.spawn = raw.spawn || null;
    } else return null;
    return typeof m.src === 'string' && m.src ? m : null;
  }
  function loadMaps() {
    var names = [];
    try { if (window.Android && Android.listMaps) names = String(Android.listMaps()).split(',').filter(Boolean); } catch (_) {}
    if (!names.length && window.VALK_MAP_FILES) names = window.VALK_MAP_FILES.slice();
    return Promise.all(names.map(function (n) {
      return new Promise(function (ok) {
        var s = document.createElement('script'); s.src = 'maps/' + n;
        s.onload = s.onerror = function () { ok(); }; document.head.appendChild(s);
      });
    })).then(function () {
      var all = window.VALK_MAPS || {};
      return Promise.all(Object.keys(all).map(function (k) {
        var m = null; try { m = normMap(mkey(k), all[k]); } catch (e) { console.warn(e); }
        if (!m) { console.warn('mapa ignorado: ' + k); return null; }
        return loadImg(m.src).then(function (im) { m.img = im; m.T = im.width / m.w; MAPS[m.key] = m; })
          .catch(function () { console.warn('mapa sem imagem: ' + k); });
      }));
    });
  }

  /* ---- escala do modo mapa: pixels de tela por pixel da imagem ---- */
  function mapK() {
    var w = cv.width, h = cv.height, vt = w >= h ? CAM.mapViewW : CAM.mapViewWPortrait, k = w / (vt * CM.T);
    if (k >= 1.5) k = Math.round(k);
    return Math.max(0.1, k);
  }
  function blockedMap(x, y, r) {
    if (x < r || y < r || x > CM.w - r || y > CM.h - r) return true;
    var tx, ty, t, cx, cy, dx, dy;
    for (ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) for (tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (tx < 0 || ty < 0 || tx >= CM.w || ty >= CM.h) continue;
      t = CM.types[ty * CM.w + tx]; if (t !== 1 && t !== 3) continue;
      cx = Math.max(tx, Math.min(x, tx + 1)); cy = Math.max(ty, Math.min(y, ty + 1)); dx = x - cx; dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }
  function moveMap(dx, dy) {
    var nx = player.x + dx, ny = player.y + dy, r = PLAYER.r;
    if (!blockedMap(nx, player.y, r)) player.x = nx;
    if (!blockedMap(player.x, ny, r)) player.y = ny;
  }
  function pickMon(list) {
    var tot = 0, i; for (i = 0; i < list.length; i++) tot += list[i].rate;
    var rr = Math.random() * tot; for (i = 0; i < list.length; i++) { rr -= list[i].rate; if (rr <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function checkGrass(moved) {
    var tx = Math.floor(player.x), ty = Math.floor(player.y);
    var i = (tx >= 0 && ty >= 0 && tx < CM.w && ty < CM.h) ? ty * CM.w + tx : -1;
    if (i < 0 || CM.types[i] !== 2) { grassAcc = 0; return; }
    grassAcc += moved;
    if (grassAcc < 1) return;
    grassAcc = 0;
    var z = CM.zones[CM.zid[i]] || CM.zones[1], list = z && z.list;
    if (!list || !list.length || encCool > 0) return;
    if (Math.random() * 100 < CM.taxa) {
      var m = pickMon(list), lv = m.min + Math.floor(Math.random() * (m.max - m.min + 1));
      encCool = 2;
      if (window.ValkOnEncounter) window.ValkOnEncounter({ mapa: CM.key, nome: m.n, nivel: lv });
      else toast('Um ' + m.n + ' selvagem apareceu! (nv ' + lv + ')', 2.6);
    }
  }
  function checkWarp() {
    var tx = Math.floor(player.x), ty = Math.floor(player.y), w = CM.warps[tx + ',' + ty];
    if (!w) { warpLock = false; return; }
    if (warpLock || tr) return;
    warpLock = true; travel(w.to, w.tx, w.ty);
  }

  /* ---- troca de mapa (com escurecimento) ---- */
  function enterMap(m, tx, ty) {
    mode = 'mapa'; CM = m;
    if (!(typeof tx === 'number' && typeof ty === 'number' && tx >= 0 && ty >= 0 && tx < m.w && ty < m.h)) {
      if (m.spawn) { tx = m.spawn.x; ty = m.spawn.y; } else { tx = Math.floor(m.w / 2); ty = Math.floor(m.h / 2); }
    }
    player.x = tx + 0.5; player.y = ty + 0.5; player.z = 0; player.moving = false;
    cam.x = player.x; cam.y = player.y; warpLock = true; grassAcc = 0; camLimits();
  }
  function enterIsland(x, y) {
    mode = 'ilha'; CM = null; player.x = x; player.y = y; player.z = C.floorAt(W, x, y); player.moving = false;
    cam.x = x; cam.y = y; camLimits();
  }
  function travel(to, tx, ty) {
    if (tr) return false;
    var k = mkey(to), isl = (k === 'ilha'), m = MAPS[k];
    if (!isl && !m) { toast(k ? 'Mapa "' + to + '" não encontrado.' : 'Entrada sem destino.', 3); return false; }
    tr = { t: 0, done: false, go: function () { if (isl) enterIsland(12, 12.6); else enterMap(m, tx, ty); } };
    return true;
  }
  function gateTarget() {
    if (MAPS.rota1) return 'rota1';
    var ks = Object.keys(MAPS).sort(), i; for (i = 0; i < ks.length; i++) if (ks[i] !== 'inicio') return ks[i];
    return null;
  }

  function loadWorld() {
    W = C.buildWorld(); shadowImg = makeShadow();
    return Promise.all([
      loadImg(window.VALK_ATLAS_PNG).then(function (i) { atlasImg = i; }),
      loadImg(window.VALK_PLAYER_PNG).then(function (i) { sprImg = i; }),
      loadMaps()
    ]);
  }

  /* ---------- entrada ---------- */
  function setupInput() {
    window.addEventListener('keydown', function (e) { if (!running) return; keys[e.key.toLowerCase()] = true; if (e.key === 'Escape') stop(); if (/^(arrow|w|a|s|d| )/i.test(e.key)) e.preventDefault(); });
    window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
    var pad = document.getElementById('wpad'), knob = document.getElementById('wknob');
    function upd(e) {
      var r = pad.getBoundingClientRect(), R = r.width / 2, dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R), l = Math.sqrt(dx * dx + dy * dy);
      var k = Math.min(1, l / R); if (l > 0) { dx /= l; dy /= l; }
      stick.x = dx * k; stick.y = -dy * k;
      knob.style.transform = 'translate(' + (dx * k * R * 0.55) + 'px,' + (dy * k * R * 0.55) + 'px)';
    }
    pad.addEventListener('pointerdown', function (e) { stick.id = e.pointerId; try { pad.setPointerCapture(e.pointerId); } catch (_) {} upd(e); e.preventDefault(); });
    pad.addEventListener('pointermove', function (e) { if (e.pointerId === stick.id) upd(e); });
    function end(e) { if (e.pointerId !== stick.id) return; stick.id = null; stick.x = stick.y = 0; knob.style.transform = 'translate(0,0)'; }
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
    var run = document.getElementById('wrun');
    run.addEventListener('pointerdown', function (e) { keys.shift = true; run.classList.add('on'); e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { run.addEventListener(n, function () { keys.shift = false; run.classList.remove('on'); }); });
    document.getElementById('wmenu').addEventListener('click', stop);
  }

  function toast(msg, secs) {
    var t = document.getElementById('wtoast'); t.textContent = msg; t.classList.add('on'); toastT = secs || 2.5;
  }

  /* ---------- logica ---------- */
  function camLimits() {
    if (mode === 'mapa' && CM) {
      var tw = CM.T * mapK(), hw = cv.width / (2 * tw), hh = cv.height / (2 * tw);
      cam.x = CM.w <= 2 * hw ? CM.w / 2 : clamp(cam.x, hw, CM.w - hw);
      cam.y = CM.h <= 2 * hh ? CM.h / 2 : clamp(cam.y, hh, CM.h - hh);
      return;
    }
    ensureView();
    var hw2 = cv.width / (2 * V.TW), hh2 = cv.height / (2 * V.TH);
    var xlo = hw2 - 0.4, xhi = V.X - hw2 + 0.4, ylo = hh2 - 0.9, yhi = V.Y + 1.8 - hh2;
    cam.x = xlo > xhi ? V.X / 2 : clamp(cam.x, xlo, xhi);
    cam.y = ylo > yhi ? (ylo + yhi) / 2 : clamp(cam.y, ylo, yhi);
  }
  function update(dt) {
    if (tr) { tr.t += dt; if (!tr.done && tr.t >= 0.22) { tr.done = true; tr.go(); } if (tr.t >= 0.44) tr = null; }
    if (encCool > 0) encCool -= dt;
    var ix = stick.x, iy = stick.y;
    if (keys.a || keys.arrowleft) ix -= 1; if (keys.d || keys.arrowright) ix += 1;
    if (keys.w || keys.arrowup) iy += 1; if (keys.s || keys.arrowdown) iy -= 1;
    if (tr) { ix = 0; iy = 0; }
    var mag = Math.sqrt(ix * ix + iy * iy);
    if (mag > 1) { ix /= mag; iy /= mag; mag = 1; }
    var dead = 0.18; player.moving = mag > dead;
    if (player.moving) {
      player.run = !!keys.shift || mag > 0.9 && stick.id !== null;
      var sp = player.run ? PLAYER.run : PLAYER.walk, k = Math.min(1, (mag - dead) / (1 - dead)) * sp * dt / mag;
      var ox = player.x, oy = player.y;
      if (mode === 'mapa') moveMap(ix * k, -iy * k); else C.move(W, player, ix * k, iy * k, PLAYER.r);
      if (Math.abs(ix) > Math.abs(iy)) player.dir = ix > 0 ? 'right' : 'left'; else player.dir = iy > 0 ? 'back' : 'front';
      player.t += dt * (player.run ? 1.35 : 1);
      var moved = Math.sqrt((player.x - ox) * (player.x - ox) + (player.y - oy) * (player.y - oy));
      if (moved === 0) player.t -= dt * 0.7;
      if (mode === 'mapa') checkGrass(moved);
    } else { player.t = 0; }
    if (mode === 'mapa') { player.z = 0; checkWarp(); }
    else {
      player.z = C.floorAt(W, player.x, player.y);
      if (!tr && player.y > 13.5 && Math.abs(player.x - 12) < 1.3) {   /* portão ao norte */
        var g = gateTarget();
        if (g) travel(g, null, null); else if (toastT <= 0) toast('Saída para a Rota 1 — em breve!', 3);
      }
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) document.getElementById('wtoast').classList.remove('on'); }
    var f = Math.min(1, dt * CAM.follow);
    cam.x += (player.x - cam.x) * f; cam.y += (player.y - cam.y) * f;
    camLimits();
  }

  function spriteFrame() {
    var d = player.dir, side = d === 'left' || d === 'right', name, flip = d === 'left' ? 1 : 0, bob = 0;
    if (!player.moving) name = side ? 'idle_side' : d === 'back' ? 'idle_back' : 'idle_front';
    else if (player.run) {
      var s = Math.floor(player.t * 9);
      if (side) name = (s % 2) ? 'run_sb' : 'run_sa';
      else { name = d === 'back' ? 'run_back' : 'run_front'; flip = s % 2; }
      bob = Math.abs(Math.sin(player.t * 9 * Math.PI)) * 0.07;
    } else {
      var w = Math.floor(player.t * 7);
      if (side) name = ['walk_s1', 'walk_s2', 'walk_s3', 'walk_s2'][w % 4];
      else { name = d === 'back' ? 'walk_back' : 'walk_front'; flip = w % 2; }
      bob = Math.abs(Math.sin(player.t * 7 * Math.PI)) * 0.045;
    }
    return { rc: FR[name], flip: flip, bob: bob };
  }

  /* ---------- desenho ---------- */
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5), w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }

  function drawIsland(time) {
    ensureView();
    var Wd = cv.width, Hd = cv.height, TW = V.TW, TH = V.TH, i, n;
    var ox = Math.round(Wd / 2 - cam.x * TW), oy = Math.round(Hd / 2 + cam.y * TH);
    smooth(ctx);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, Wd, Hd);
    var wl = V.water;
    if (wl.length) {
      ctx.save(); ctx.beginPath();
      for (i = 0; i < wl.length; i += 2) ctx.rect(ox + wl[i] * TW, oy - (wl[i + 1] + 1) * TH + V.drop, TW, TH);
      ctx.clip();
      var su = time * 0.000035, sv = Math.sin(time * 0.0007) * 0.02 + time * 0.00002;
      ctx.fillStyle = V.pat;
      var tx = ox - su * V.wpw, ty = oy - sv * V.wph;
      ctx.save(); ctx.translate(tx, ty); ctx.fillRect(-tx, -ty, Wd, Hd); ctx.restore();
      tx = ox + (su - 0.37) * V.wpw; ty = oy + (sv - 0.21) * V.wph;
      ctx.globalAlpha = 0.28; ctx.save(); ctx.translate(tx, ty); ctx.fillRect(-tx, -ty, Wd, Hd); ctx.restore();
      ctx.globalAlpha = 1; ctx.restore();
    }
    var lx = ox, ly = oy - V.Y * TH - V.pad, L = V.layer;
    var s0x = Math.max(0, -lx), s0y = Math.max(0, -ly);
    var sw = Math.min(L.width - s0x, Wd - (lx + s0x)), sh = Math.min(L.height - s0y, Hd - (ly + s0y));
    if (sw > 0 && sh > 0) ctx.drawImage(L, s0x, s0y, sw, sh, lx + s0x, ly + s0y, sw, sh);
    var fr = spriteFrame(), ppx = ox + player.x * TW, ppy = oy - (player.y + player.z) * TH;
    var srx = (0.4 - fr.bob) * TW, sry = (0.4 - fr.bob) * 0.75 * TH;
    ctx.drawImage(shadowImg, ppx - srx, ppy - sry, 2 * srx, 2 * sry);
    var list = V.dyn; n = list.length; i = 0;
    while (i < n && list[i].y > player.y) { drawObj(list[i], ox, oy, TW, TH, Wd, Hd); i++; }
    drawPlayer(fr, ppx, oy - player.y * TH, TW);
    for (; i < n; i++) drawObj(list[i], ox, oy, TW, TH, Wd, Hd);
  }

  function drawMapMode() {
    var Wd = cv.width, Hd = cv.height, k = mapK(), tw = CM.T * k;
    var ox = Math.round(Wd / 2 - cam.x * tw), oy = Math.round(Hd / 2 - cam.y * tw);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, Wd, Hd);
    ctx.imageSmoothingEnabled = k < 1;
    ctx.drawImage(CM.img, ox, oy, Math.round(CM.img.width * k), Math.round(CM.img.height * k));
    var fr = spriteFrame(), px = ox + player.x * tw, py = oy + player.y * tw;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(shadowImg, px - 0.4 * tw, py - 0.15 * tw, 0.8 * tw, 0.3 * tw);
    drawPlayer(fr, px, py, tw);
  }

  function draw(time) {
    resize();
    if (mode === 'mapa' && CM) drawMapMode(); else drawIsland(time);
    if (tr) {                                            /* escurece ao trocar de mapa */
      var a = tr.t < 0.22 ? tr.t / 0.22 : (0.44 - tr.t) / 0.22;
      ctx.globalAlpha = clamp(a, 0, 1); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1;
    }
  }

  function drawObj(d, ox, oy, TW, TH, Wd, Hd) {
    var px = Math.round(ox + d.x * TW - d.dw / 2), py = Math.round(oy - d.y * TH - d.dh);
    if (px > Wd || px + d.dw < 0 || py > Hd || py + d.dh < 0) return;
    ctx.drawImage(atlasImg, d.r.x, d.r.y, d.r.w, d.r.h, px, py, d.dw, d.dh);
  }

  function drawPlayer(fr, px, py, TW) {
    var hh = PLAYER.hh * TW, ww = hh * CELL.w / CELL.h;
    px = Math.round(px); py = Math.round(py - (player.z + fr.bob) * TW);
    var sx = fr.rc[0] * CELL.w, sy = fr.rc[1] * CELL.h;
    ctx.imageSmoothingEnabled = true;
    if (fr.flip) {
      ctx.save(); ctx.translate(px, py); ctx.scale(-1, 1);
      ctx.drawImage(sprImg, sx, sy, CELL.w, CELL.h, -ww / 2, -hh, ww, hh); ctx.restore();
    } else ctx.drawImage(sprImg, sx, sy, CELL.w, CELL.h, px - ww / 2, py - hh, ww, hh);
  }

  function loop(t) {
    if (!running) return;
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016); lastT = t;
    update(dt); draw(t); raf = requestAnimationFrame(loop);
  }

  /* ---------- API ---------- */
  function init() {
    root = document.getElementById('world'); cv = document.getElementById('wcanvas');
    ctx = cv.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D indisponivel');
    setupInput();
  }

  function start() {
    root = root || document.getElementById('world');
    root.classList.remove('hidden');
    function go() {
      resize(); tr = null;
      player.dir = 'front';
      if (MAPS.inicio) enterMap(MAPS.inicio, null, null); else enterIsland(W.spawn.x, W.spawn.y);
      document.getElementById('wload').classList.add('hidden');
      running = true; lastT = performance.now(); raf = requestAnimationFrame(loop);
      toast('Use o joystick (ou WASD) para explorar Valkémon', 3.5);
    }
    if (loaded) { go(); return; }
    document.getElementById('wload').classList.remove('hidden');
    try {
      if (!started) { init(); started = true; }
      setTimeout(function () {
        loadWorld().then(function () { loaded = true; go(); }).catch(fail);
      }, 30);
    } catch (e) { fail(e); }
  }
  function fail(e) {
    console.warn(e);
    document.getElementById('wload').textContent = 'Não foi possível abrir o mundo: ' + (e && e.message ? e.message : e);
    setTimeout(stop, 2800);
  }
  function stop() {
    running = false; cancelAnimationFrame(raf); keys = {}; stick.x = stick.y = 0; stick.id = null;
    document.getElementById('world').classList.add('hidden');
    var l = document.getElementById('wload'); l.textContent = 'Carregando mundo…'; l.classList.add('hidden');
    if (window.ValkOnWorldExit) window.ValkOnWorldExit();
  }

  window.ValkWorld = { start: start, stop: stop, camera: CAM, maps: MAPS, isRunning: function () { return running || !document.getElementById('world').classList.contains('hidden'); } };
})();
