/* Valkémon - mundo explorável em 2D (canvas 2D, diorama pixel art, câmera inclinada fixa).
 * Chão, barrancos, água e todos os objetos vêm do ATLAS (js/atlas_data.js).
 * Layout e colisões: js/world_core.js (não mudou). Controles: iguais aos da versão 3D.
 *
 * Projeção (visão de cima inclinada, igual à referência):
 *   tela_x = (x - cam.x) * TW + largura/2
 *   tela_y = (cam.y - y) * TH + altura/2        (TH = TW * sen(inclinação) ~ 0,77 * TW)
 * Sprites ficam "em pé": o pé do sprite fica no ponto (x, y) do mundo.
 * Objetos e personagem são desenhados juntos, de norte (y alto) para sul (y baixo).
 */
(function () {
  'use strict';
  var C = window.ValkCore;

  /* ---------- parametros ---------- */
  /* viewW = quantos quadradinhos cabem na largura da tela (maior = mapa mais inteiro, personagem menor) */
  var CAM = { pitchDeg: 50, follow: 5, viewW: 22, viewWPortrait: 13 };
  var PLAYER = { r: 0.2, walk: 2.3, run: 4.1, hh: 1.0 };
  var BG = '#0f121c';                                  /* fundo escuro ao redor da ilha */
  var ISLAND_DEPTH = 1.0, SHORE_DEPTH = 0.35, WATER_DROP = 0.3;
  var CELL = { w: 112, h: 160 };
  var FR = { /* [coluna, linha] no atlas do personagem */
    idle_front: [0, 0], idle_back: [1, 0], idle_side: [3, 0], walk_front: [4, 0], walk_back: [0, 1],
    walk_s1: [1, 1], walk_s2: [2, 1], walk_s3: [3, 1], run_front: [4, 1], run_back: [0, 2], run_sa: [1, 2], run_sb: [2, 2]
  };
  var PITCH = CAM.pitchDeg * Math.PI / 180, SIN = Math.sin(PITCH), COS = Math.cos(PITCH);
  var GRASS = ['gA', 'gA', 'gA', 'gC', 'gA', 'gD', 'gA', 'gC'], STONE = ['st1', 'st2', 'st3', 'st1', 'st2'];
  var BUILD = { centro: 1, casa: 1, mercado: 1 };
  var DECOR = /^(fb[A-Z]|fPink|fWhite|tuft|tall)/;     /* flores e tufos: vão direto para o chão pré-desenhado */

  var root, cv, ctx, started = false, loaded = false, running = false, raf = 0, lastT = 0;
  var W, atlasImg, sprImg, shadowImg, V = null;
  var player = { x: 0, y: 0, z: 0, dir: 'front', moving: false, run: false, t: 0 };
  var cam = { x: 0, y: 0 }, keys = {}, stick = { x: 0, y: 0, id: null, cx: 0, cy: 0 }, toastT = 0;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(x, y) { return (((x * 73856093) ^ (y * 19349663)) >>> 0); }
  function loadImg(src) {
    return new Promise(function (ok, err) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { err(new Error('imagem')); }; i.src = src; });
  }
  function mkCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function smooth(g) { g.imageSmoothingEnabled = true; try { g.imageSmoothingQuality = 'high'; } catch (_) {} }

  /* sombra suave (elipse com borda esmaecida) reaproveitada por todos */
  function makeShadow() {
    var c = mkCanvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,13,0.38)'); gr.addColorStop(0.35, 'rgba(0,0,13,0.38)'); gr.addColorStop(1, 'rgba(0,0,13,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
  }

  /* ---------- montagem da cena para uma escala (TW) ----------
     Pré-desenha o chão inteiro (tiles + barrancos + sombras + flores) num canvas fora da tela.
     A cada quadro só se copia a parte visível. Refeito só se o tamanho da tela mudar. */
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

    /* 1) chão (um quadradinho por célula); água fica de fora (é animada a cada quadro) */
    for (y = 0; y < Y; y++) for (x = 0; x < X; x++) {
      var t = g[y][x];
      if (t === 'w' || t === 'p') v.water.push(x, y);
      if (t === 'w') continue;
      tile(R[tileFor(t, x, y)], x * TW, rowTop(y), TW, TH);
    }
    /* 2) barrancos de terra: borda sul da ilha e margens sul do lago */
    var cr = R.cliff;
    for (y = 0; y < Y; y++) for (x = 0; x < X; x++) {
      if (!land(g[y][x])) continue;
      var out = (y === 0);
      if (!out && g[y - 1][x] !== 'w') continue;
      var hp = out ? v.depth : v.shore, srcH = out ? cr.h : cr.h * 0.5, top = rowTop(y) + TH;
      g2.drawImage(atlasImg, cr.x + 0.5, cr.y + 0.5, cr.w - 1, srcH - 1, x * TW, top, TW, hp);
      g2.fillStyle = 'rgba(6,6,16,0.12)'; g2.fillRect(x * TW, top, TW, hp);
    }
    /* 3) sombras suaves dos objetos */
    W.objs.forEach(function (o) {
      var r = R[o.n]; if (!r || !o.sh) return;
      var sw = (r.sw || r.w) * o.s, rx, ry, cy;
      if (BUILD[o.n]) { rx = sw * 0.5; ry = 0.55; cy = o.y + 0.25; }
      else if (/^(tree|pine)/.test(o.n)) { rx = sw * 0.36; ry = rx * 0.5; cy = o.y + 0.1; }
      else { rx = sw * 0.55; ry = Math.max(0.12, rx * 0.5); cy = o.y + 0.05; }
      g2.drawImage(shadowImg, (o.x - rx) * TW, v.pad + (Y - cy - ry) * TH, 2 * rx * TW, 2 * ry * TH);
    });
    /* 4) flores/tufos entram no chão; o resto vai para a lista de objetos (ordenada por y) */
    W.objs.forEach(function (o) {
      var r = R[o.n]; if (!r) return;
      var dw = (r.sw || r.w) * o.s * TW, dh = (r.sh || r.h) * o.s * TW;
      if (DECOR.test(o.n)) { g2.drawImage(atlasImg, r.x, r.y, r.w, r.h, o.x * TW - dw / 2, v.pad + (Y - o.y) * TH - dh, dw, dh); return; }
      v.dyn.push({ r: r, x: o.x, y: o.y, dw: Math.max(1, Math.round(dw)), dh: Math.max(1, Math.round(dh)) });
    });
    v.dyn.sort(function (a, b) { return b.y - a.y; });         /* norte primeiro, sul por cima */
    v.layer = lc;

    /* água: tile do atlas repetido (cobre 2 x 2 quadradinhos) */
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

  function loadWorld() {
    W = C.buildWorld(); shadowImg = makeShadow();
    return Promise.all([
      loadImg(window.VALK_ATLAS_PNG).then(function (i) { atlasImg = i; }),
      loadImg(window.VALK_PLAYER_PNG).then(function (i) { sprImg = i; })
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
      stick.x = dx * k; stick.y = -dy * k;                       /* tela: cima = norte (+Y) */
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
  /* a câmera nunca mostra o vazio: se a tela for maior que a ilha, centraliza */
  function camLimits() {
    ensureView();
    var hw = cv.width / (2 * V.TW), hh = cv.height / (2 * V.TH);
    var xlo = hw - 0.4, xhi = V.X - hw + 0.4, ylo = hh - 0.9, yhi = V.Y + 1.8 - hh;
    cam.x = xlo > xhi ? V.X / 2 : clamp(cam.x, xlo, xhi);
    cam.y = ylo > yhi ? (ylo + yhi) / 2 : clamp(cam.y, ylo, yhi);
  }
  function update(dt) {
    var ix = stick.x, iy = stick.y;
    if (keys.a || keys.arrowleft) ix -= 1; if (keys.d || keys.arrowright) ix += 1;
    if (keys.w || keys.arrowup) iy += 1; if (keys.s || keys.arrowdown) iy -= 1;
    var mag = Math.sqrt(ix * ix + iy * iy);
    if (mag > 1) { ix /= mag; iy /= mag; mag = 1; }
    var dead = 0.18; player.moving = mag > dead;
    if (player.moving) {
      player.run = !!keys.shift || mag > 0.9 && stick.id !== null;
      var sp = player.run ? PLAYER.run : PLAYER.walk, k = Math.min(1, (mag - dead) / (1 - dead)) * sp * dt / mag;
      var ox = player.x, oy = player.y;
      C.move(W, player, ix * k, iy * k, PLAYER.r);
      if (Math.abs(ix) > Math.abs(iy)) player.dir = ix > 0 ? 'right' : 'left'; else player.dir = iy > 0 ? 'back' : 'front';
      player.t += dt * (player.run ? 1.35 : 1);
      if (ox === player.x && oy === player.y) player.t -= dt * 0.7;     /* encostado na parede: anda mais devagar */
    } else { player.t = 0; }
    player.z = C.floorAt(W, player.x, player.y);
    /* gatilho: portao ao norte */
    if (player.y > 13.5 && Math.abs(player.x - 12) < 1.3 && toastT <= 0) toast('Saída para a Rota 1 — em breve!', 3);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) document.getElementById('wtoast').classList.remove('on'); }
    /* camera segue com suavidade (angulo fixo) */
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

  function draw(time) {
    resize(); ensureView();
    var Wd = cv.width, Hd = cv.height, TW = V.TW, TH = V.TH, i, n;
    var ox = Math.round(Wd / 2 - cam.x * TW), oy = Math.round(Hd / 2 + cam.y * TH);   /* tela = (ox + x*TW, oy - y*TH) */
    smooth(ctx);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, Wd, Hd);

    /* 1) água com leve animação (dois tons deslizando devagar, um para cada lado) */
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

    /* 2) chão pré-desenhado (copia só a parte visível) */
    var lx = ox, ly = oy - V.Y * TH - V.pad, L = V.layer;
    var s0x = Math.max(0, -lx), s0y = Math.max(0, -ly);
    var sw = Math.min(L.width - s0x, Wd - (lx + s0x)), sh = Math.min(L.height - s0y, Hd - (ly + s0y));
    if (sw > 0 && sh > 0) ctx.drawImage(L, s0x, s0y, sw, sh, lx + s0x, ly + s0y, sw, sh);

    /* 3) sombra do personagem */
    var fr = spriteFrame(), ppx = ox + player.x * TW, ppy = oy - (player.y + player.z) * TH;
    var srx = (0.4 - fr.bob) * TW, sry = (0.4 - fr.bob) * 0.75 * TH;
    ctx.drawImage(shadowImg, ppx - srx, ppy - sry, 2 * srx, 2 * sry);

    /* 4) objetos + personagem juntos, de norte para sul */
    var list = V.dyn; n = list.length; i = 0;
    while (i < n && list[i].y > player.y) { drawObj(list[i], ox, oy, TW, TH, Wd, Hd); i++; }
    drawPlayer(fr, ppx, oy - player.y * TH, TW);
    for (; i < n; i++) drawObj(list[i], ox, oy, TW, TH, Wd, Hd);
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
      resize(); ensureView();
      player.x = W.spawn.x; player.y = W.spawn.y; player.z = C.floorAt(W, player.x, player.y); player.dir = 'front';
      cam.x = player.x; cam.y = player.y; camLimits();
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

  window.ValkWorld = { start: start, stop: stop, camera: CAM, isRunning: function () { return running || !document.getElementById('world').classList.contains('hidden'); } };
})();
