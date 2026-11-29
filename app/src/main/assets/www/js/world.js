/* Valkémon - mundo explorável em 2D (canvas 2D).
 * Mapas feitos no editor (window.VALK_MAPS, arquivos em assets/www/maps/*.js):
 * a imagem do mapa é o chão, a grade dá colisão / mato / entradas / início.
 * Entradas (portas) trocam de mapa pelo nome. O jogo começa no mapa "inicio"
 * (ou no primeiro mapa que existir).
 */
(function () {
  'use strict';
  /* ---------- parametros ---------- */
  /* viewW = quantos quadradinhos cabem na largura da tela (maior = mapa mais inteiro, personagem menor) */
  var CAM = { follow: 5, mapViewW: 15, mapViewWPortrait: 9 };
  var PLAYER = { r: 0.2, walk: 2.3, run: 4.1, hh: 1.0 };
  var BG = '#0f121c';
  var CELL = { w: 112, h: 160 };
  var FR = {
    idle_front: [0, 0], idle_back: [1, 0], idle_side: [3, 0], walk_front: [4, 0], walk_back: [0, 1],
    walk_s1: [1, 1], walk_s2: [2, 1], walk_s3: [3, 1], run_front: [4, 1], run_back: [0, 2], run_sa: [1, 2], run_sb: [2, 2]
  };

  var root, cv, ctx, started = false, loaded = false, running = false, raf = 0, lastT = 0;
  var sprImg, shadowImg;
  var player = { x: 0, y: 0, z: 0, dir: 'front', moving: false, run: false, t: 0 };
  var cam = { x: 0, y: 0 }, keys = {}, stick = { x: 0, y: 0, id: null, cx: 0, cy: 0 }, toastT = 0;

  /* estado dos mapas do editor */
  var MAPS = {}, CM = null, tr = null, warpLock = false, grassAcc = 0, encCool = 0;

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
    CM = m;
    if (!(typeof tx === 'number' && typeof ty === 'number' && tx >= 0 && ty >= 0 && tx < m.w && ty < m.h)) {
      if (m.spawn) { tx = m.spawn.x; ty = m.spawn.y; } else { tx = Math.floor(m.w / 2); ty = Math.floor(m.h / 2); }
    }
    player.x = tx + 0.5; player.y = ty + 0.5; player.z = 0; player.moving = false;
    cam.x = player.x; cam.y = player.y; warpLock = true; grassAcc = 0; camLimits();
  }
  function travel(to, tx, ty) {
    if (tr) return false;
    var k = mkey(to), m = MAPS[k];
    if (!m) { toast(k ? 'Mapa "' + to + '" não encontrado.' : 'Entrada sem destino.', 3); return false; }
    tr = { t: 0, done: false, go: function () { enterMap(m, tx, ty); } };
    return true;
  }
  function loadWorld() {
    shadowImg = makeShadow();
    return Promise.all([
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
    if (!CM) return;
    var tw = CM.T * mapK(), hw = cv.width / (2 * tw), hh = cv.height / (2 * tw);
    cam.x = CM.w <= 2 * hw ? CM.w / 2 : clamp(cam.x, hw, CM.w - hw);
    cam.y = CM.h <= 2 * hh ? CM.h / 2 : clamp(cam.y, hh, CM.h - hh);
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
      moveMap(ix * k, -iy * k);
      if (Math.abs(ix) > Math.abs(iy)) player.dir = ix > 0 ? 'right' : 'left'; else player.dir = iy > 0 ? 'back' : 'front';
      player.t += dt * (player.run ? 1.35 : 1);
      var moved = Math.sqrt((player.x - ox) * (player.x - ox) + (player.y - oy) * (player.y - oy));
      if (moved === 0) player.t -= dt * 0.7;
      checkGrass(moved);
    } else { player.t = 0; }
    player.z = 0; checkWarp();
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
    if (CM) drawMapMode();
    if (tr) {                                            /* escurece ao trocar de mapa */
      var a = tr.t < 0.22 ? tr.t / 0.22 : (0.44 - tr.t) / 0.22;
      ctx.globalAlpha = clamp(a, 0, 1); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1;
    }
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
      var first = MAPS.inicio || MAPS[Object.keys(MAPS).sort()[0]];
      if (!first) { fail(new Error('nenhum mapa em assets/www/maps')); return; }
      enterMap(first, null, null);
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
