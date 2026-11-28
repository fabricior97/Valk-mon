/* Valkémon - Editor de mapas (interface). ES5 de propósito, para rodar em WebView antigo. */
(function () {
  'use strict';
  var Core = window.ValkEdCore;
  function $(id) { return document.getElementById(id); }

  var stage = $('stage'), cv = $('cv'), ctx = cv.getContext('2d');
  var mapCv = document.createElement('canvas'), mctx = mapCv.getContext('2d');
  var srcCv = document.createElement('canvas'), sctx = srcCv.getContext('2d');
  var dpr = 1, cssW = 300, cssH = 300, checker = null, drawQueued = false;

  var SWATCH = ['#000000', '#ffffff', '#7c7c7c', '#bcbcbc', '#d83a3a', '#f08030', '#f8d030', '#78c850',
    '#3f8f3f', '#2a5a2a', '#6890f0', '#2a4aa8', '#a05a2c', '#d8b078', '#a040a0', '#f8a8c8'];
  var BG = { grama: [92, 174, 74], terra: [176, 138, 90], agua: [63, 127, 208], preto: [0, 0, 0] };
  var TILE_COLOR = { 1: 'rgba(230,50,50,.42)', 2: 'rgba(60,200,70,.48)', 3: 'rgba(50,120,230,.48)', 4: 'rgba(250,210,40,.6)' };
  var TOOL_TYPE = { bloq: 1, mato: 2, agua: 3, livre: 0 };
  var TOOLS_MAP = [['lapis', '✏️', 'Lápis'], ['borracha', '🧽', 'Borracha'], ['balde', '🪣', 'Balde'], ['conta', '💧', 'Cor'], ['mover', '✋', 'Mover'], '|',
    ['bloq', '🚫', 'Bloqueado'], ['mato', '🌿', 'Mato'], ['agua', '🌊', 'Água'], ['livre', '⬜', 'Livre'], ['entrada', '🚪', 'Entrada'], ['inicio', '📍', 'Início'], '|',
    ['png', '🖼', 'Abrir PNG'], ['colar', '📋', 'Colar']];
  var TOOLS_SRC = [['recortar', '✂️', 'Recortar'], ['mover', '✋', 'Mover'], '|', ['png', '📂', 'Outro PNG'], ['voltar', '⬅', 'Voltar ao mapa']];

  var S = { ed: null, name: 'mapa1', tool: 'lapis', color: [0, 0, 0, 255], size: 1, grid: true, logic: true, snap: true, expand: true,
    view: 'mapa', vm: { z: 1, ox: 0, oy: 0 }, vs: { z: 1, ox: 0, oy: 0 }, src: null, sel: null, stamp: null, dirty: false };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function hex2(n) { var s = n.toString(16); return s.length < 2 ? '0' + s : s; }
  function toHex(c) { return '#' + hex2(c[0]) + hex2(c[1]) + hex2(c[2]); }
  function fromHex(s) { return [parseInt(s.substr(1, 2), 16), parseInt(s.substr(3, 2), 16), parseInt(s.substr(5, 2), 16), 255]; }
  function slug(s) {
    s = String(s || '').toLowerCase().replace(/[áàãâä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[íìîï]/g, 'i').replace(/[óòõôö]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ç/g, 'c');
    s = s.replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return s || 'mapa';
  }
  var toastTimer = 0;
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, ms || 2400);
  }

  /* ---------- tela ---------- */
  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = Math.max(50, stage.clientWidth); cssH = Math.max(50, stage.clientHeight);
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    need();
  }
  function need() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(function () { drawQueued = false; draw(); }); }

  function curView() { return S.view === 'mapa' ? S.vm : S.vs; }
  function imgSize() { if (S.view === 'mapa') { var m = S.ed.map; return [m.pw, m.ph]; } return [S.src.w, S.src.h]; }
  function fit(v, iw, ih) {
    var z = Math.min(cssW / iw, cssH / ih) * 0.95;
    z = z >= 1 ? Math.floor(z) : Math.max(0.1, z); z = Math.min(z, 32);
    v.z = z; v.ox = (cssW - iw * z) / 2; v.oy = (cssH - ih * z) / 2;
  }
  function clampView(v, iw, ih) {
    var mg = 48; v.ox = clamp(v.ox, mg - iw * v.z, cssW - mg); v.oy = clamp(v.oy, mg - ih * v.z, cssH - mg);
  }
  function toImg(v, p) { return { x: Math.floor((p.x - v.ox) / v.z), y: Math.floor((p.y - v.oy) / v.z) }; }

  /* imagem do mapa -> canvas de exibição */
  function flushAll() {
    var m = S.ed.map;
    if (mapCv.width !== m.pw || mapCv.height !== m.ph) { mapCv.width = m.pw; mapCv.height = m.ph; }
    var id = mctx.createImageData(m.pw, m.ph); id.data.set(m.px); mctx.putImageData(id, 0, 0);
  }
  function flushRect(r) {
    if (!r) return;
    var m = S.ed.map, x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(m.pw, r.x + r.w), y1 = Math.min(m.ph, r.y + r.h);
    if (x1 <= x0 || y1 <= y0) return;
    var w = x1 - x0, h = y1 - y0, id = mctx.createImageData(w, h), y;
    for (y = 0; y < h; y++) id.data.set(m.px.subarray(((y0 + y) * m.pw + x0) * 4, ((y0 + y) * m.pw + x0 + w) * 4), y * w * 4);
    mctx.putImageData(id, x0, y0);
  }

  function makeChecker() {
    var c = document.createElement('canvas'); c.width = 16; c.height = 16; var g = c.getContext('2d');
    g.fillStyle = '#3a3d4a'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#2c2e3a'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8);
    checker = ctx.createPattern(c, 'repeat');
  }

  function drawVisible(img, v, iw, ih) {
    var sx0 = Math.max(0, Math.floor(-v.ox / v.z)), sy0 = Math.max(0, Math.floor(-v.oy / v.z));
    var sx1 = Math.min(iw, Math.ceil((cssW - v.ox) / v.z)), sy1 = Math.min(ih, Math.ceil((cssH - v.oy) / v.z));
    if (sx1 <= sx0 || sy1 <= sy0) return;
    var dx = v.ox + sx0 * v.z, dy = v.oy + sy0 * v.z, dw = (sx1 - sx0) * v.z, dh = (sy1 - sy0) * v.z;
    ctx.fillStyle = checker; ctx.fillRect(dx, dy, dw, dh);
    ctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, dx, dy, dw, dh);
  }
  function gridLines(v, iw, ih, step, color) {
    if (step * v.z < 4) return;
    var i, sx, sy, ya = Math.max(0, v.oy), yb = Math.min(cssH, v.oy + ih * v.z), xa = Math.max(0, v.ox), xb = Math.min(cssW, v.ox + iw * v.z);
    var a = Math.max(0, Math.floor(-v.ox / v.z / step)), b = Math.min(Math.floor(iw / step), Math.ceil((cssW - v.ox) / v.z / step));
    ctx.beginPath();
    for (i = a; i <= b; i++) { sx = Math.round(v.ox + i * step * v.z) + 0.5; ctx.moveTo(sx, ya); ctx.lineTo(sx, yb); }
    a = Math.max(0, Math.floor(-v.oy / v.z / step)); b = Math.min(Math.floor(ih / step), Math.ceil((cssH - v.oy) / v.z / step));
    for (i = a; i <= b; i++) { sy = Math.round(v.oy + i * step * v.z) + 0.5; ctx.moveTo(xa, sy); ctx.lineTo(xb, sy); }
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.stroke();
  }

  function draw() {
    if (!S.ed) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#14161e'; ctx.fillRect(0, 0, cssW, cssH);
    ctx.imageSmoothingEnabled = false;
    if (!checker) makeChecker();
    if (S.view === 'mapa') drawMap(); else drawSource();
  }

  function drawMap() {
    var m = S.ed.map, v = S.vm, T = m.T, x, y, i, t;
    drawVisible(mapCv, v, m.pw, m.ph);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.strokeRect(v.ox + 0.5, v.oy + 0.5, m.pw * v.z, m.ph * v.z);
    if (S.logic) {
      var tx0 = Math.max(0, Math.floor(-v.ox / v.z / T)), ty0 = Math.max(0, Math.floor(-v.oy / v.z / T));
      var tx1 = Math.min(m.wt - 1, Math.floor((cssW - v.ox) / v.z / T)), ty1 = Math.min(m.ht - 1, Math.floor((cssH - v.oy) / v.z / T));
      var ts = T * v.z;
      for (y = ty0; y <= ty1; y++) for (x = tx0; x <= tx1; x++) {
        t = m.tiles[y * m.wt + x];
        if (!t) continue;
        ctx.fillStyle = TILE_COLOR[t]; ctx.fillRect(v.ox + x * ts, v.oy + y * ts, ts, ts);
        if (t === 4 && ts >= 16) { ctx.fillStyle = '#000'; ctx.font = 'bold ' + Math.floor(ts * 0.55) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('E', v.ox + x * ts + ts / 2, v.oy + y * ts + ts / 2); }
      }
      if (m.spawn) {
        var sx = v.ox + m.spawn.x * ts, sy = v.oy + m.spawn.y * ts;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(sx + 1, sy + 1, ts - 2, ts - 2);
        ctx.fillStyle = '#fff'; ctx.font = 'bold ' + Math.max(8, Math.floor(ts * 0.6)) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('I', sx + ts / 2, sy + ts / 2);
      }
    }
    if (S.grid) {
      gridLines(v, m.pw, m.ph, T, 'rgba(255,255,255,.28)');
      if (v.z >= 8) gridLines(v, m.pw, m.ph, 1, 'rgba(255,255,255,.08)');
    }
    if (S.stamp) {
      var st = S.stamp;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(srcCv, st.sx, st.sy, st.sw, st.sh, v.ox + st.x * v.z, v.oy + st.y * v.z, st.sw * v.z, st.sh * v.z);
      ctx.globalAlpha = 1;
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.strokeRect(v.ox + st.x * v.z, v.oy + st.y * v.z, st.sw * v.z, st.sh * v.z); ctx.setLineDash([]);
    }
  }
  function drawSource() {
    var v = S.vs, s = S.src;
    drawVisible(srcCv, v, s.w, s.h);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.strokeRect(v.ox + 0.5, v.oy + 0.5, s.w * v.z, s.h * v.z);
    if (S.grid) gridLines(v, s.w, s.h, S.ed.map.T, 'rgba(255,255,255,.22)');
    if (S.sel) {
      var r = S.sel;
      ctx.fillStyle = 'rgba(80,160,255,.28)'; ctx.fillRect(v.ox + r.x * v.z, v.oy + r.y * v.z, r.w * v.z, r.h * v.z);
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(v.ox + r.x * v.z, v.oy + r.y * v.z, r.w * v.z, r.h * v.z); ctx.setLineDash([]);
    }
  }

  function setInfo(p) {
    var el = $('info'), v = curView(), m = S.ed.map, txt;
    if (S.view === 'mapa') {
      txt = m.wt + '×' + m.ht + ' tiles · ' + m.pw + '×' + m.ph + ' px · zoom ' + (Math.round(v.z * 10) / 10) + '×';
      if (p) { var ip = toImg(v, p); if (ip.x >= 0 && ip.y >= 0 && ip.x < m.pw && ip.y < m.ph) txt += ' · px ' + ip.x + ',' + ip.y + ' · tile ' + Math.floor(ip.x / m.T) + ',' + Math.floor(ip.y / m.T); }
    } else {
      txt = 'PNG ' + S.src.w + '×' + S.src.h + ' px · zoom ' + (Math.round(v.z * 10) / 10) + '×';
      if (p) { var q = toImg(v, p); if (q.x >= 0 && q.y >= 0 && q.x < S.src.w && q.y < S.src.h) txt += ' · px ' + q.x + ',' + q.y; }
    }
    el.textContent = txt;
  }

  /* ---------- editor / projeto ---------- */
  function setEditor(map, name, keepView) {
    S.ed = Core.createEditor(map); if (name) S.name = name;
    S.stamp = null; flushAll();
    if (!keepView) fit(S.vm, map.pw, map.ph);
    renderAll(); setInfo(null); updateUndo();
  }
  function updateUndo() {
    $('bUndo').disabled = !S.ed || !S.ed.undo.length; $('bRedo').disabled = !S.ed || !S.ed.redo.length;
  }
  function afterEdit(rect) { S.dirty = true; if (rect) flushRect(rect); need(); updateUndo(); }

  function newMap(nome, w, h, T, bg) {
    var m = Core.createMap(w, h, T, bg === 'transparente' ? null : BG[bg]);
    setEditor(m, nome); S.dirty = true;
  }

  /* ---------- ferramentas ---------- */
  function renderTools() {
    var list = S.view === 'mapa' ? TOOLS_MAP : TOOLS_SRC, h = '', i, t, on;
    for (i = 0; i < list.length; i++) {
      t = list[i];
      if (t === '|') { h += '<div class="sep"></div>'; continue; }
      on = (S.view === 'mapa' ? (S.stamp ? t[0] === 'colar' : t[0] === S.tool) : t[0] === S.tool);
      h += '<button class="tool' + (on ? ' on' : '') + '" data-tool="' + t[0] + '"><span class="ic">' + t[1] + '</span><span class="lb">' + t[2] + '</span></button>';
    }
    $('tools').innerHTML = h;
    $('bView').disabled = !S.src;
    $('bView').textContent = S.view === 'mapa' ? '🖼' : '🗺';
  }
  function swatchHtml() {
    var h = '', i, cur = toHex(S.color);
    for (i = 0; i < SWATCH.length; i++) h += '<span class="sw' + (SWATCH[i] === cur ? ' cur' : '') + '" data-c="' + SWATCH[i] + '" style="background:' + SWATCH[i] + '"></span>';
    return h;
  }
  function sizeSel() {
    var h = '<label>Pincel <select id="szSel">', a = [1, 2, 3, 4, 6, 8], i;
    for (i = 0; i < a.length; i++) h += '<option' + (a[i] === S.size ? ' selected' : '') + '>' + a[i] + '</option>';
    return h + '</select></label>';
  }
  function renderOpts() {
    var h = '', m = S.ed.map, T = m.T;
    if (S.view === 'fonte') {
      h += '<button data-act="selAll">Tudo</button>';
      h += '<button class="pri" data-act="toMap"' + (S.sel ? '' : ' disabled') + '>Colar no mapa ▶</button>';
      h += '<label><input type="checkbox" id="ckSnap"' + (S.snap ? ' checked' : '') + '> Encaixar na grade (' + T + 'px)</label>';
      h += '<span class="hint">' + (S.sel ? 'Seleção: ' + S.sel.w + '×' + S.sel.h + ' px' : 'Arraste para escolher a parte da imagem') + '</span>';
    } else if (S.stamp) {
      h += '<button class="pri" data-act="place">✔ Colocar</button><button data-act="cancelStamp">✖ Sair</button>';
      h += '<label>Marcar como <select id="selMark">';
      var mk = [['none', 'Nada'], ['1', 'Bloqueado'], ['2', 'Mato'], ['3', 'Água'], ['0', 'Livre']], i;
      for (i = 0; i < mk.length; i++) h += '<option value="' + mk[i][0] + '"' + (S.stamp.mark === mk[i][0] ? ' selected' : '') + '>' + mk[i][1] + '</option>';
      h += '</select></label>';
      h += '<label><input type="checkbox" id="ckSnap"' + (S.snap ? ' checked' : '') + '> Encaixar</label>';
      h += '<label><input type="checkbox" id="ckExp"' + (S.expand ? ' checked' : '') + '> Aumentar mapa</label>';
      h += '<span class="hint">Arraste para mover e toque em Colocar</span>';
    } else {
      var t = S.tool;
      if (t === 'lapis') h += '<input type="color" id="colIn" value="' + toHex(S.color) + '">' + swatchHtml() + sizeSel();
      else if (t === 'borracha') h += sizeSel() + '<span class="hint">Apaga deixando transparente</span>';
      else if (t === 'balde') h += '<input type="color" id="colIn" value="' + toHex(S.color) + '">' + swatchHtml();
      else if (t === 'conta') h += '<span class="hint">Toque em um pixel para pegar a cor</span>';
      else if (t === 'mover') h += '<span class="hint">Arraste para mover o mapa (ou use 2 dedos)</span>';
      else if (TOOL_TYPE.hasOwnProperty(t)) h += '<span class="hint">Arraste para pintar: ' + ({ bloq: 'Bloqueado (não anda)', mato: 'Mato (aparecem Valkémon)', agua: 'Água', livre: 'Livre (apaga a marca)' })[t] + '</span>';
      else if (t === 'entrada') h += '<span class="hint">Toque num quadradinho para criar/editar a entrada</span>';
      else if (t === 'inicio') h += '<span class="hint">Toque onde o jogador começa</span>';
    }
    $('opts').innerHTML = h;
  }
  function renderAll() { renderTools(); renderOpts(); need(); }

  $('opts').addEventListener('click', function (e) {
    var el = e.target, a = el.getAttribute && el.getAttribute('data-act');
    if (el.getAttribute && el.getAttribute('data-c')) { S.color = fromHex(el.getAttribute('data-c')); renderOpts(); return; }
    if (!a) return;
    if (a === 'selAll' && S.src) { S.sel = { x: 0, y: 0, w: S.src.w, h: S.src.h }; renderOpts(); need(); }
    else if (a === 'toMap') startStamp();
    else if (a === 'place') placeStamp();
    else if (a === 'cancelStamp') { S.stamp = null; S.tool = 'lapis'; renderAll(); }
  });
  $('opts').addEventListener('change', function (e) {
    var id = e.target.id;
    if (id === 'ckSnap') S.snap = e.target.checked;
    else if (id === 'ckExp') S.expand = e.target.checked;
    else if (id === 'selMark') S.stamp.mark = e.target.value;
    else if (id === 'szSel') S.size = parseInt(e.target.value, 10) || 1;
    else if (id === 'colIn') { S.color = fromHex(e.target.value); renderOpts(); }
  });
  $('opts').addEventListener('input', function (e) { if (e.target.id === 'colIn') S.color = fromHex(e.target.value); });

  $('tools').addEventListener('click', function (e) {
    var el = e.target; while (el && el !== this && !(el.getAttribute && el.getAttribute('data-tool'))) el = el.parentNode;
    if (!el || el === this) return;
    var t = el.getAttribute('data-tool');
    if (t === 'png') { $('fPng').click(); return; }
    if (t === 'colar') { startStamp(); return; }
    if (t === 'voltar') { setView('mapa'); return; }
    S.tool = t; S.stamp = null; renderAll();
  });

  function setView(v) {
    if (v === 'fonte' && !S.src) { toast('Abra um PNG primeiro'); return; }
    S.view = v; S.stamp = (v === 'fonte') ? null : S.stamp;
    if (v === 'fonte') { S.tool = (S.tool === 'mover') ? 'mover' : 'recortar'; }
    else if (S.tool === 'recortar') S.tool = 'lapis';
    renderAll(); setInfo(null);
  }

  /* ---------- PNG de origem / recorte / colar ---------- */
  function loadPngFile(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        if (img.width * img.height > 16000000) { toast('Imagem grande demais (máx. ~16 milhões de pixels)', 3500); return; }
        srcCv.width = img.width; srcCv.height = img.height; sctx.clearRect(0, 0, img.width, img.height); sctx.drawImage(img, 0, 0);
        var d = sctx.getImageData(0, 0, img.width, img.height);
        S.src = { w: img.width, h: img.height, data: d.data };
        S.sel = null; S.stamp = null; S.view = 'fonte'; S.tool = 'recortar';
        fit(S.vs, img.width, img.height); renderAll(); setInfo(null);
        toast('PNG aberto: arraste para escolher a parte');
      };
      img.onerror = function () { toast('Não consegui abrir esse PNG', 3000); };
      img.src = fr.result;
    };
    fr.onerror = function () { toast('Erro ao ler o arquivo', 3000); };
    fr.readAsDataURL(file);
  }
  $('fPng').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; loadPngFile(f); e.target.value = ''; });

  function setSel(x0, y0, x1, y1) {
    var s = S.src, T = S.ed.map.T, ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    if (S.snap) { ax = Math.floor(ax / T) * T; ay = Math.floor(ay / T) * T; bx = Math.ceil((bx + 1) / T) * T - 1; by = Math.ceil((by + 1) / T) * T - 1; }
    ax = clamp(ax, 0, s.w - 1); ay = clamp(ay, 0, s.h - 1); bx = clamp(bx, 0, s.w - 1); by = clamp(by, 0, s.h - 1);
    S.sel = { x: ax, y: ay, w: bx - ax + 1, h: by - ay + 1 };
  }
  function clampSrc(ip) { return { x: clamp(ip.x, 0, S.src.w - 1), y: clamp(ip.y, 0, S.src.h - 1) }; }

  function startStamp() {
    if (!S.src || !S.sel) { toast('Abra um PNG e escolha a parte com ✂️ Recortar'); return; }
    var m = S.ed.map, v = S.vm, T = m.T, cx = (cssW / 2 - v.ox) / v.z, cy = (cssH / 2 - v.oy) / v.z;
    var x = Math.round(cx - S.sel.w / 2), y = Math.round(cy - S.sel.h / 2);
    if (S.snap) { x = Math.round(x / T) * T; y = Math.round(y / T) * T; }
    S.view = 'mapa'; S.tool = 'colar';
    S.stamp = { sx: S.sel.x, sy: S.sel.y, sw: S.sel.w, sh: S.sel.h, x: x, y: y, mark: 'none' };
    renderAll(); setInfo(null);
  }
  function placeStamp() {
    var st = S.stamp; if (!st) return;
    var ed = S.ed, resized = false, before = ed.map;
    Core.begin(ed);
    try {
      if (S.expand) { Core.ensureFits(ed, st.x + st.sw, st.y + st.sh); resized = (ed.map !== before); }
    } catch (err) { toast(err.message, 3500); }
    var r = Core.stamp(ed, S.src, st.sx, st.sy, st.sw, st.sh, st.x, st.y);
    if (st.mark !== 'none') Core.markRect(ed, st.x, st.y, st.sw, st.sh, parseInt(st.mark, 10));
    Core.commit(ed);
    if (resized) flushAll(); else flushRect(r);
    afterEdit(null); toast('Colado ✔  Mova e toque em Colocar para colar de novo');
  }

  /* ---------- toque / ponteiro ---------- */
  var ptrs = {}, nptr = 0, act = null, gest = null;
  function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  function tileLine(x0, y0, x1, y1, fn) {
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, e2;
    for (;;) {
      fn(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function col() { return S.tool === 'borracha' ? [0, 0, 0, 0] : S.color; }

  function toolDown(p) {
    var v = curView(), ip = toImg(v, p), t = S.tool, ed, m, r, c;
    setInfo(p);
    if (S.view === 'fonte') {
      if (t === 'mover') { act = { type: 'pan', sx: p.x, sy: p.y, ox: v.ox, oy: v.oy }; return; }
      c = clampSrc(ip); act = { type: 'sel', x0: c.x, y0: c.y }; setSel(c.x, c.y, c.x, c.y); renderOpts(); need(); return;
    }
    ed = S.ed; m = ed.map;
    if (S.stamp) { act = { type: 'stamp', sx: p.x, sy: p.y, x: S.stamp.x, y: S.stamp.y }; return; }
    if (t === 'mover') { act = { type: 'pan', sx: p.x, sy: p.y, ox: v.ox, oy: v.oy }; return; }
    if (t === 'lapis' || t === 'borracha') {
      Core.begin(ed); act = { type: 'draw', lx: ip.x, ly: ip.y };
      r = Core.brush(ed, ip.x, ip.y, S.size, col()); flushRect(r); need(); return;
    }
    if (t === 'balde') {
      Core.begin(ed); r = Core.fill(ed, ip.x, ip.y, S.color); Core.commit(ed);
      if (r) afterEdit(r); act = null; return;
    }
    if (t === 'conta') {
      c = Core.getPx(m, ip.x, ip.y);
      if (c && c[3] > 0) { S.color = [c[0], c[1], c[2], 255]; S.tool = 'lapis'; renderAll(); toast('Cor ' + toHex(S.color)); }
      else toast('Aqui está transparente');
      act = null; return;
    }
    if (TOOL_TYPE.hasOwnProperty(t)) {
      var tx = Math.floor(ip.x / m.T), ty = Math.floor(ip.y / m.T);
      Core.begin(ed); Core.setTile(ed, tx, ty, TOOL_TYPE[t]); act = { type: 'tile', tx: tx, ty: ty, val: TOOL_TYPE[t] }; need(); return;
    }
    if (t === 'entrada') { act = { type: 'tap', sx: p.x, sy: p.y, moved: false, tx: Math.floor(ip.x / m.T), ty: Math.floor(ip.y / m.T) }; return; }
    if (t === 'inicio') {
      Core.begin(ed); Core.setSpawn(ed, Math.floor(ip.x / m.T), Math.floor(ip.y / m.T)); act = { type: 'spawn' }; need(); return;
    }
  }
  function toolMove(p) {
    if (!act) return;
    var v = curView(), ip = toImg(v, p), ed = S.ed, m = ed.map, r, tx, ty, c, sz;
    setInfo(p);
    switch (act.type) {
      case 'pan': sz = imgSize(); v.ox = act.ox + (p.x - act.sx); v.oy = act.oy + (p.y - act.sy); clampView(v, sz[0], sz[1]); need(); break;
      case 'draw': r = Core.line(ed, act.lx, act.ly, ip.x, ip.y, S.size, col()); act.lx = ip.x; act.ly = ip.y; flushRect(r); need(); break;
      case 'tile':
        tx = Math.floor(ip.x / m.T); ty = Math.floor(ip.y / m.T);
        if (tx !== act.tx || ty !== act.ty) { tileLine(act.tx, act.ty, tx, ty, function (x, y) { Core.setTile(ed, x, y, act.val); }); act.tx = tx; act.ty = ty; need(); }
        break;
      case 'spawn':
        tx = Math.floor(ip.x / m.T); ty = Math.floor(ip.y / m.T);
        if (tx !== act.tx || ty !== act.ty) { Core.setSpawn(ed, tx, ty); act.tx = tx; act.ty = ty; need(); }
        break;
      case 'tap': if (dist(p, { x: act.sx, y: act.sy }) > 8) act.moved = true; break;
      case 'stamp':
        S.stamp.x = Math.round(act.x + (p.x - act.sx) / v.z); S.stamp.y = Math.round(act.y + (p.y - act.sy) / v.z);
        if (S.snap) { S.stamp.x = Math.round(S.stamp.x / m.T) * m.T; S.stamp.y = Math.round(S.stamp.y / m.T) * m.T; }
        need(); break;
      case 'sel': c = clampSrc(ip); setSel(act.x0, act.y0, c.x, c.y); need(); break;
    }
  }
  function toolUp() {
    if (!act) return;
    var a = act; act = null;
    if (a.type === 'draw' || a.type === 'tile' || a.type === 'spawn') { Core.commit(S.ed); afterEdit(null); }
    else if (a.type === 'tap') { if (!a.moved) warpDialog(a.tx, a.ty); }
    else if (a.type === 'sel') renderOpts();
  }
  function endActForGesture() {
    if (act && (act.type === 'draw' || act.type === 'tile' || act.type === 'spawn')) { Core.commit(S.ed); afterEdit(null); }
    act = null;
  }

  function startGesture() {
    var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]], v = curView();
    gest = { d: Math.max(10, dist(a, b)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, z: v.z, ox: v.ox, oy: v.oy };
  }
  function doGesture() {
    var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]], v = curView(), sz = imgSize();
    var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, z = clamp(gest.z * dist(a, b) / gest.d, 0.1, 48);
    var px = (gest.cx - gest.ox) / gest.z, py = (gest.cy - gest.oy) / gest.z;
    v.z = z; v.ox = cx - px * z; v.oy = cy - py * z; clampView(v, sz[0], sz[1]); setInfo(null); need();
  }

  cv.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    if (!ptrs[e.pointerId]) nptr++;
    ptrs[e.pointerId] = pos(e);
    if (nptr === 1) toolDown(ptrs[e.pointerId]);
    else if (nptr === 2) { endActForGesture(); startGesture(); }
  });
  cv.addEventListener('pointermove', function (e) {
    if (!ptrs[e.pointerId]) return;
    ptrs[e.pointerId] = pos(e);
    if (nptr >= 2) { if (gest) doGesture(); } else if (nptr === 1) toolMove(ptrs[e.pointerId]);
  });
  function ptrUp(e) {
    if (!ptrs[e.pointerId]) return;
    delete ptrs[e.pointerId]; nptr = Math.max(0, nptr - 1);
    if (nptr < 2) gest = null;
    if (nptr === 0) toolUp();
  }
  cv.addEventListener('pointerup', ptrUp); cv.addEventListener('pointercancel', ptrUp);

  /* ---------- botões do topo ---------- */
  $('bUndo').addEventListener('click', function () { if (Core.undo(S.ed)) { flushAll(); S.dirty = true; need(); updateUndo(); setInfo(null); } });
  $('bRedo').addEventListener('click', function () { if (Core.redo(S.ed)) { flushAll(); S.dirty = true; need(); updateUndo(); setInfo(null); } });
  $('bFit').addEventListener('click', function () { var sz = imgSize(); fit(curView(), sz[0], sz[1]); setInfo(null); need(); });
  $('bGrid').addEventListener('click', function () { S.grid = !S.grid; this.classList.toggle('on', S.grid); need(); });
  $('bLogic').addEventListener('click', function () { S.logic = !S.logic; this.classList.toggle('on', S.logic); need(); });
  $('bView').addEventListener('click', function () { setView(S.view === 'mapa' ? 'fonte' : 'mapa'); });
  $('bMenu').addEventListener('click', menuDialog);

  /* ---------- janelas ---------- */
  function modal(html, wire) { $('mbox').innerHTML = html; $('modal').classList.remove('hidden'); if (wire) wire(); }
  function closeModal() { $('modal').classList.add('hidden'); $('mbox').innerHTML = ''; }
  function modalOpen() { return !$('modal').classList.contains('hidden'); }
  $('modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
  $('mbox').addEventListener('click', function (e) { if (e.target.getAttribute && e.target.getAttribute('data-m') === 'close') closeModal(); });

  function menuDialog() {
    modal('<h3>Menu</h3><div class="menu">' +
      '<button data-k="novo">📄 Novo mapa</button><button data-k="abrir">📂 Abrir mapa (.json)</button>' +
      '<button data-k="png">🖼 Abrir PNG para recortar</button><button data-k="tam">📐 Tamanho do mapa</button>' +
      '<button data-k="mato">🌿 Valkémon do mato</button><button data-k="exp">📤 Exportar para o jogo</button>' +
      '<button data-k="ajuda">❓ Ajuda</button></div><div class="btns"><button data-m="close">Fechar</button></div>', function () {
        $('mbox').querySelector('.menu').onclick = function (e) {
          var k = e.target.getAttribute('data-k'); if (!k) return; closeModal();
          if (k === 'novo') newDialog(); else if (k === 'abrir') $('fMap').click(); else if (k === 'png') $('fPng').click();
          else if (k === 'tam') sizeDialog(); else if (k === 'mato') matoDialog(); else if (k === 'exp') exportDialog(); else helpDialog();
        };
      });
  }

  function newDialog() {
    modal('<h3>Novo mapa</h3><label>Nome<input id="nNome" value="' + esc(S.name) + '"></label>' +
      '<div class="row"><label>Largura (tiles)<input id="nW" type="number" value="24" min="1"></label><label>Altura (tiles)<input id="nH" type="number" value="15" min="1"></label></div>' +
      '<div class="row"><label>Tamanho do tile (px)<select id="nT"><option>8</option><option selected>16</option><option>32</option></select></label>' +
      '<label>Fundo<select id="nBg"><option value="grama">Grama</option><option value="terra">Terra</option><option value="agua">Água</option><option value="preto">Preto</option><option value="transparente">Transparente</option></select></label></div>' +
      '<p>Máximo: cerca de 2048×2048 pixels (ex.: 128×128 tiles de 16 px).</p>' +
      '<div class="btns"><button class="pri" id="nOk">Criar</button><button data-m="close">Cancelar</button></div>', function () {
        $('nOk').onclick = function () {
          try {
            newMap($('nNome').value.trim() || 'mapa1', parseInt($('nW').value, 10) || 0, parseInt($('nH').value, 10) || 0, parseInt($('nT').value, 10), $('nBg').value);
            closeModal();
          } catch (err) { toast(err.message, 3500); }
        };
      });
  }

  function sizeDialog() {
    var m = S.ed.map, ax = 0, ay = 0, i, g = '';
    for (i = 0; i < 9; i++) g += '<button data-a="' + i + '"' + (i === 0 ? ' class="on"' : '') + '>' + ['↖', '↑', '↗', '←', '•', '→', '↙', '↓', '↘'][i] + '</button>';
    modal('<h3>Tamanho do mapa</h3><p>Agora: ' + m.wt + '×' + m.ht + ' tiles (' + m.pw + '×' + m.ph + ' px)</p>' +
      '<div class="row"><label>Largura (tiles)<input id="sW" type="number" min="1" value="' + m.wt + '"></label><label>Altura (tiles)<input id="sH" type="number" min="1" value="' + m.ht + '"></label></div>' +
      '<p>Onde fica o mapa atual (o espaço novo aparece do lado oposto):</p><div class="anc">' + g + '</div><p id="sInfo"></p>' +
      '<div class="btns"><button class="pri" id="sOk">Aplicar</button><button data-m="close">Cancelar</button></div>', function () {
        function upd() { var w = parseInt($('sW').value, 10) || 0, h = parseInt($('sH').value, 10) || 0; $('sInfo').textContent = '= ' + (w * m.T) + '×' + (h * m.T) + ' px'; }
        $('sW').oninput = upd; $('sH').oninput = upd; upd();
        $('mbox').querySelector('.anc').onclick = function (e) {
          var a = e.target.getAttribute('data-a'); if (a === null) return; a = parseInt(a, 10); ax = a % 3; ay = Math.floor(a / 3);
          var bs = this.querySelectorAll('button'), k; for (k = 0; k < bs.length; k++) bs[k].classList.toggle('on', k === a);
        };
        $('sOk').onclick = function () {
          var w = parseInt($('sW').value, 10) || 0, h = parseInt($('sH').value, 10) || 0, changed;
          Core.begin(S.ed);
          try { changed = Core.resize(S.ed, w, h, ax, ay); } catch (err) { Core.commit(S.ed); toast(err.message, 3500); return; }
          Core.commit(S.ed); closeModal();
          if (changed) { flushAll(); afterEdit(null); setInfo(null); toast('Mapa agora ' + w + '×' + h + ' tiles'); }
        };
      });
  }

  function warpDialog(tx, ty) {
    var m = S.ed.map;
    if (tx < 0 || ty < 0 || tx >= m.wt || ty >= m.ht) return;
    var w = m.warps[tx + ',' + ty] || { destino: '', dx: 0, dy: 0 };
    modal('<h3>Entrada no tile ' + tx + ',' + ty + '</h3><label>Mapa de destino (nome)<input id="wDest" value="' + esc(w.destino) + '" placeholder="ex.: casa1"></label>' +
      '<div class="row"><label>Chega no tile X<input id="wX" type="number" value="' + w.dx + '"></label><label>Chega no tile Y<input id="wY" type="number" value="' + w.dy + '"></label></div>' +
      '<p>O jogador sai do mapa de destino neste ponto (X,Y em tiles; linha 0 = topo).</p>' +
      '<div class="btns"><button class="pri" id="wOk">Salvar</button><button id="wDel">Apagar entrada</button><button data-m="close">Cancelar</button></div>', function () {
        $('wOk').onclick = function () {
          Core.begin(S.ed); Core.setWarp(S.ed, tx, ty, { destino: slug($('wDest').value), dx: parseInt($('wX').value, 10) || 0, dy: parseInt($('wY').value, 10) || 0 });
          Core.commit(S.ed); closeModal(); afterEdit(null);
        };
        $('wDel').onclick = function () { Core.begin(S.ed); Core.setTile(S.ed, tx, ty, 0); Core.commit(S.ed); closeModal(); afterEdit(null); };
      });
  }

  function matoDialog() {
    var mt = S.ed.map.mato, lines = [], i;
    for (i = 0; i < mt.lista.length; i++) lines.push(mt.lista[i].nome + ',' + mt.lista[i].min + ',' + mt.lista[i].max);
    modal('<h3>Valkémon do mato</h3><label>Chance de encontro por passo (%)<input id="mTaxa" type="number" min="0" max="100" value="' + mt.taxa + '"></label>' +
      '<label>Lista (um por linha: nome,nível mínimo,nível máximo)<textarea id="mLista" placeholder="Ratlet,2,4">' + esc(lines.join('\n')) + '</textarea></label>' +
      '<p>Vale para todos os quadradinhos pintados como 🌿 Mato neste mapa.</p>' +
      '<div class="btns"><button class="pri" id="mOk">Salvar</button><button data-m="close">Cancelar</button></div>', function () {
        $('mOk').onclick = function () {
          var out = [], ls = $('mLista').value.split('\n'), k, p;
          for (k = 0; k < ls.length; k++) {
            p = ls[k].split(','); if (!p[0].trim()) continue;
            var mn = parseInt(p[1], 10) || 1, mx = parseInt(p[2], 10) || mn; out.push({ nome: p[0].trim(), min: Math.min(mn, mx), max: Math.max(mn, mx) });
          }
          S.ed.map.mato = { taxa: clamp(parseInt($('mTaxa').value, 10) || 0, 0, 100), lista: out };
          S.dirty = true; closeModal(); toast('Salvo');
        };
      });
  }

  function helpDialog() {
    modal('<h3>Como usar</h3>' +
      '<p><b>1.</b> Toque em 🖼 <b>Abrir PNG</b>, arraste o dedo sobre a parte que quer (✂️ Recortar) e toque em <b>Colar no mapa</b>.</p>' +
      '<p><b>2.</b> Arraste para posicionar e toque em <b>✔ Colocar</b>. Dá para colar várias vezes. Em “Marcar como” escolha se aquele pedaço é bloqueado, mato ou água.</p>' +
      '<p><b>3.</b> Use ✏️ 🧽 🪣 para ajustar pixel por pixel. Dois dedos: zoom e mover.</p>' +
      '<p><b>4.</b> 🚫 Bloqueado, 🌿 Mato (onde aparecem Valkémon), 🌊 Água, 🚪 Entrada (toque no tile e diga o mapa de destino), 📍 Início.</p>' +
      '<p><b>5.</b> ☰ → <b>Tamanho do mapa</b> para aumentar ou diminuir. ☰ → <b>Exportar</b> gera os arquivos em Download/ValkMapas.</p>' +
      '<p>O trabalho é salvo sozinho e volta quando você abrir o app de novo.</p>' +
      '<div class="btns"><button data-m="close">Fechar</button></div>');
  }

  /* ---------- exportar / abrir / autosave ---------- */
  var A = window.Android;
  function b64text(s) { return btoa(unescape(encodeURIComponent(s))); }
  function fallbackSave(name, mime, data, isB64) {
    var a = document.createElement('a');
    a.href = 'data:' + mime + ';base64,' + (isB64 ? data : b64text(data)); a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    return 'OK:' + name;
  }
  function saveText(folder, name, mime, text) { return A ? A.saveText(folder, name, mime, text) : fallbackSave(name, mime, text, false); }
  function saveB64(folder, name, mime, b64) { return A ? A.saveBase64(folder, name, mime, b64) : fallbackSave(name, mime, b64, true); }

  function exportDialog() {
    modal('<h3>Exportar para o jogo</h3><label>Nome do mapa<input id="eNome" value="' + esc(S.name) + '"></label>' +
      '<p>Cria 3 arquivos na pasta <b>Download/ValkMapas</b>:<br>• <b>nome.png</b> – imagem do mapa<br>• <b>nome.json</b> – dados (grade, entradas, mato) e serve para reabrir no editor<br>• <b>nome.js</b> – tudo junto, pronto para por em assets/www/js do jogo</p>' +
      '<div class="res hidden" id="eRes"></div>' +
      '<div class="btns"><button class="pri" id="eOk">Exportar</button><button data-m="close">Fechar</button></div>', function () {
        $('eOk').onclick = function () { doExport($('eNome').value); };
      });
  }
  function doExport(nome) {
    var s = slug(nome), m = S.ed.map, url, projeto, js, res = [], r, ok = true;
    S.name = s; flushAll(); url = mapCv.toDataURL('image/png');
    projeto = Core.toJSON(m, s, s + '.png', url);
    js = '/* Mapa "' + s + '" gerado pelo Editor de Mapas Valkémon. Linha 0 da grade = topo da imagem. */\n' +
      'window.VALK_MAPS = window.VALK_MAPS || {};\nwindow.VALK_MAPS[' + JSON.stringify(s) + '] = ' + JSON.stringify(projeto) + ';\n';
    r = saveB64('ValkMapas', s + '.png', 'image/png', url.split(',')[1]); res.push(r);
    r = saveText('ValkMapas', s + '.json', 'application/json', JSON.stringify(projeto, null, 1)); res.push(r);
    r = saveText('ValkMapas', s + '.js', 'text/javascript', js); res.push(r);
    var i; for (i = 0; i < res.length; i++) if (res[i].indexOf('OK') !== 0) ok = false;
    var el = $('eRes'); el.classList.remove('hidden');
    el.textContent = (ok ? 'Pronto! Arquivos em Download/ValkMapas:\n' : 'Algo deu errado:\n') + res.join('\n');
    if (ok) S.dirty = true;
  }

  function loadProjectText(text, silent) {
    var j;
    try { j = JSON.parse(text); } catch (e) { toast('Arquivo inválido', 3000); return; }
    if (!j || j.formato !== 'valkmap') { toast('Esse arquivo não é um mapa do editor', 3500); return; }
    if (!j.imagemDados) { toast('Esse .json não tem a imagem embutida', 3500); return; }
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        var g = c.getContext('2d'); g.drawImage(img, 0, 0);
        var d = g.getImageData(0, 0, img.width, img.height);
        var map = Core.fromJSON(j, d.data, img.width, img.height);
        setEditor(map, j.nome); S.dirty = false; if (!silent) toast('Mapa aberto: ' + j.nome);
      } catch (err) { toast('Erro ao abrir: ' + err.message, 3500); }
    };
    img.onerror = function () { toast('Imagem do mapa corrompida', 3500); };
    img.src = j.imagemDados;
  }
  $('fMap').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    var fr = new FileReader(); fr.onload = function () { loadProjectText(fr.result, false); }; fr.onerror = function () { toast('Erro ao ler', 3000); }; fr.readAsText(f);
  });

  function autosave() {
    if (!S.dirty || !A || nptr > 0 || !S.ed) return;
    try {
      flushAll();
      var url = mapCv.toDataURL('image/png');
      A.putPrivate('autosave.json', JSON.stringify(Core.toJSON(S.ed.map, slug(S.name), slug(S.name) + '.png', url)));
      S.dirty = false;
    } catch (e) { /* tenta de novo depois */ }
  }
  setInterval(autosave, 20000);
  document.addEventListener('visibilitychange', function () { if (document.hidden) autosave(); });

  /* botão voltar do Android */
  function back() {
    if (modalOpen()) { closeModal(); return; }
    if (S.stamp) { S.stamp = null; S.tool = 'lapis'; renderAll(); return; }
    if (S.view === 'fonte') { setView('mapa'); return; }
    autosave(); if (A) A.exit();
  }
  window.ValkEd = { autosave: autosave, back: back };

  /* ---------- início ---------- */
  window.addEventListener('resize', function () { resizeCanvas(); });
  resizeCanvas();
  var saved = A ? A.getPrivate('autosave.json') : '';
  S.ed = Core.createEditor(Core.createMap(24, 15, 16, BG.grama));
  flushAll(); fit(S.vm, S.ed.map.pw, S.ed.map.ph); renderAll(); setInfo(null); updateUndo();
  if (saved) loadProjectText(saved, true);
  if (A) A.ready();
  else toast('Modo navegador (teste)');
})();
