/* Valkémon - Editor de mapas: núcleo (sem DOM, testável).
 * O mapa é uma imagem RGBA (map.px) + uma grade de quadradinhos (tiles) com o tipo de cada um.
 * Tipos: 0 livre, 1 bloqueado, 2 mato (aparecem Valkémon), 3 água, 4 entrada (porta).
 * Linha 0 da grade = topo da imagem.
 */
(function (root) {
  'use strict';

  var CH = 32;                       /* tamanho dos blocos do desfazer (px) */
  var MAX_PIXELS = 4194304;          /* 2048 x 2048 */
  var HIST_BYTES = 48 * 1024 * 1024;
  var TYPE_CHARS = '.#mae';          /* livre, bloqueado, mato, água, entrada */

  var cbuf = new ArrayBuffer(4), c8 = new Uint8Array(cbuf), c32 = new Uint32Array(cbuf);
  function pack(r, g, b, a) { c8[0] = r; c8[1] = g; c8[2] = b; c8[3] = a; return c32[0]; }

  function createMap(wt, ht, T, fill) {
    var pw = wt * T, ph = ht * T;
    if (wt < 1 || ht < 1 || pw * ph > MAX_PIXELS) throw new Error('Tamanho inválido (máximo ~2048x2048 px)');
    var m = { T: T, wt: wt, ht: ht, pw: pw, ph: ph, px: new Uint8ClampedArray(pw * ph * 4), tiles: new Uint8Array(wt * ht),
      warps: {}, spawn: null, mato: { taxa: 10, lista: [] } };
    if (fill) {
      var p = pack(fill[0], fill[1], fill[2], 255), v = new Uint32Array(m.px.buffer), i;
      for (i = 0; i < v.length; i++) v[i] = p;
    }
    return m;
  }

  function cloneState(m) {
    return { T: m.T, wt: m.wt, ht: m.ht, pw: m.pw, ph: m.ph, px: new Uint8ClampedArray(m.px), tiles: new Uint8Array(m.tiles),
      warps: JSON.parse(JSON.stringify(m.warps)), spawn: m.spawn ? { x: m.spawn.x, y: m.spawn.y } : null,
      mato: JSON.parse(JSON.stringify(m.mato)) };
  }

  /* ---------- editor = mapa + histórico ---------- */
  function createEditor(map) { return { map: map, undo: [], redo: [], cur: null, bytes: 0 }; }

  function begin(ed) { ed.cur = { chunks: {}, tiles: {}, spawn: null, state: null, bytes: 0 }; }
  function entryEmpty(e) {
    var k; if (e.state || e.spawn) return false;
    for (k in e.chunks) return false; for (k in e.tiles) return false; return true;
  }
  function commit(ed) {
    var e = ed.cur; ed.cur = null;
    if (!e || entryEmpty(e)) return false;
    ed.undo.push(e); ed.redo = []; ed.bytes += e.bytes;
    while (ed.bytes > HIST_BYTES && ed.undo.length > 1) { ed.bytes -= ed.undo.shift().bytes; }
    return true;
  }
  function ensureCur(ed) { if (!ed.cur) begin(ed); }

  /* guarda os blocos que serão alterados (antes de mexer) */
  function touchRect(ed, x, y, w, h) {
    ensureCur(ed);
    var m = ed.map, x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(m.pw, x + w), y1 = Math.min(m.ph, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    var cx, cy, key, c;
    for (cy = Math.floor(y0 / CH); cy <= Math.floor((y1 - 1) / CH); cy++)
      for (cx = Math.floor(x0 / CH); cx <= Math.floor((x1 - 1) / CH); cx++) {
        key = cx + ',' + cy;
        if (ed.cur.chunks[key]) continue;
        c = readChunk(m, cx, cy); ed.cur.chunks[key] = c; ed.cur.bytes += c.data.length + 64;
      }
  }
  function readChunk(m, cx, cy) {
    var x0 = cx * CH, y0 = cy * CH, w = Math.min(CH, m.pw - x0), h = Math.min(CH, m.ph - y0), d = new Uint8ClampedArray(w * h * 4), r;
    for (r = 0; r < h; r++) d.set(m.px.subarray(((y0 + r) * m.pw + x0) * 4, ((y0 + r) * m.pw + x0 + w) * 4), r * w * 4);
    return { x: x0, y: y0, w: w, h: h, data: d };
  }
  function writeChunk(m, c) {
    var r; for (r = 0; r < c.h; r++) m.px.set(c.data.subarray(r * c.w * 4, (r + 1) * c.w * 4), ((c.y + r) * m.pw + c.x) * 4);
  }

  function touchTile(ed, i) {
    ensureCur(ed);
    if (ed.cur.tiles.hasOwnProperty(i)) return;
    var m = ed.map, x = i % m.wt, y = (i - x) / m.wt, w = m.warps[x + ',' + y];
    ed.cur.tiles[i] = { t: m.tiles[i], w: w ? JSON.parse(JSON.stringify(w)) : null }; ed.cur.bytes += 80;
  }
  function touchSpawn(ed) {
    ensureCur(ed);
    if (!ed.cur.spawn) ed.cur.spawn = { v: ed.map.spawn ? { x: ed.map.spawn.x, y: ed.map.spawn.y } : null };
  }

  function stateBytes(s) { return s.px.length + s.tiles.length + 1024; }

  /* desfazer / refazer: troca o conteúdo guardado pelo atual */
  function swap(ed, e) {
    var m, r = { chunks: {}, tiles: {}, spawn: null, state: null, bytes: e.bytes }, k, c, i, t, key, x, y;
    if (e.state) {
      r.state = cloneState(ed.map); r.bytes = stateBytes(r.state);
      ed.map = e.state; return r;
    }
    m = ed.map;
    for (k in e.chunks) { c = e.chunks[k]; r.chunks[k] = readChunk(m, c.x / CH, c.y / CH); writeChunk(m, c); }
    for (k in e.tiles) {
      i = +k; x = i % m.wt; y = (i - x) / m.wt; key = x + ',' + y; t = e.tiles[k];
      r.tiles[k] = { t: m.tiles[i], w: m.warps[key] ? JSON.parse(JSON.stringify(m.warps[key])) : null };
      m.tiles[i] = t.t; if (t.w) m.warps[key] = t.w; else delete m.warps[key];
    }
    if (e.spawn) { r.spawn = { v: m.spawn ? { x: m.spawn.x, y: m.spawn.y } : null }; m.spawn = e.spawn.v ? { x: e.spawn.v.x, y: e.spawn.v.y } : null; }
    return r;
  }
  function undo(ed) {
    if (ed.cur) commit(ed);
    var e = ed.undo.pop(); if (!e) return false;
    ed.bytes -= e.bytes; ed.redo.push(swap(ed, e)); return true;
  }
  function redo(ed) {
    var e = ed.redo.pop(); if (!e) return false;
    var r = swap(ed, e); ed.undo.push(r); ed.bytes += r.bytes; return true;
  }

  /* ---------- pixels ---------- */
  function getPx(m, x, y) {
    if (x < 0 || y < 0 || x >= m.pw || y >= m.ph) return null;
    var i = (y * m.pw + x) * 4; return [m.px[i], m.px[i + 1], m.px[i + 2], m.px[i + 3]];
  }
  /* pincel quadrado size x size; devolve o retângulo alterado */
  function brush(ed, x, y, size, rgba) {
    var m = ed.map, h0 = Math.floor((size - 1) / 2), x0 = x - h0, y0 = y - h0;
    touchRect(ed, x0, y0, size, size);
    var xx, yy, i;
    for (yy = Math.max(0, y0); yy < Math.min(m.ph, y0 + size); yy++)
      for (xx = Math.max(0, x0); xx < Math.min(m.pw, x0 + size); xx++) {
        i = (yy * m.pw + xx) * 4; m.px[i] = rgba[0]; m.px[i + 1] = rgba[1]; m.px[i + 2] = rgba[2]; m.px[i + 3] = rgba[3];
      }
    return { x: Math.max(0, x0), y: Math.max(0, y0), w: size, h: size };
  }
  function line(ed, x0, y0, x1, y1, size, rgba) {
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, e2;
    var ux0 = Math.min(x0, x1), uy0 = Math.min(y0, y1), ux1 = Math.max(x0, x1), uy1 = Math.max(y0, y1);
    for (;;) {
      brush(ed, x0, y0, size, rgba);
      if (x0 === x1 && y0 === y1) break;
      e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    var h0 = Math.floor((size - 1) / 2);
    return { x: Math.max(0, ux0 - h0), y: Math.max(0, uy0 - h0), w: ux1 - ux0 + size + 1, h: uy1 - uy0 + size + 1 };
  }
  /* balde: pinta a região contínua da mesma cor */
  function fill(ed, x, y, rgba) {
    var m = ed.map, W = m.pw, H = m.ph;
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    var v = new Uint32Array(m.px.buffer), target = v[y * W + x], rep = pack(rgba[0], rgba[1], rgba[2], rgba[3]);
    if (target === rep) return null;
    var stack = [x, y], list = [], minx = x, maxx = x, miny = y, maxy = y, seen = new Uint8Array(W * H), cx, cy, l, r, i, k;
    while (stack.length) {
      cy = stack.pop(); cx = stack.pop();
      if (seen[cy * W + cx] || v[cy * W + cx] !== target) continue;
      l = cx; while (l > 0 && v[cy * W + l - 1] === target && !seen[cy * W + l - 1]) l--;
      r = cx; while (r < W - 1 && v[cy * W + r + 1] === target && !seen[cy * W + r + 1]) r++;
      for (i = l; i <= r; i++) {
        seen[cy * W + i] = 1; list.push(cy * W + i);
        if (cy > 0 && !seen[(cy - 1) * W + i] && v[(cy - 1) * W + i] === target) stack.push(i, cy - 1);
        if (cy < H - 1 && !seen[(cy + 1) * W + i] && v[(cy + 1) * W + i] === target) stack.push(i, cy + 1);
      }
      if (l < minx) minx = l; if (r > maxx) maxx = r; if (cy < miny) miny = cy; if (cy > maxy) maxy = cy;
    }
    touchRect(ed, minx, miny, maxx - minx + 1, maxy - miny + 1);
    for (k = 0; k < list.length; k++) v[list[k]] = rep;
    return { x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1 };
  }

  /* cola um pedaço da imagem de origem (src = {w,h,data}) no mapa; transparência é respeitada */
  function stamp(ed, src, sx, sy, sw, sh, dx, dy) {
    var m = ed.map, x, y, si, di, a, ia;
    touchRect(ed, dx, dy, sw, sh);
    for (y = 0; y < sh; y++) {
      if (dy + y < 0 || dy + y >= m.ph || sy + y < 0 || sy + y >= src.h) continue;
      for (x = 0; x < sw; x++) {
        if (dx + x < 0 || dx + x >= m.pw || sx + x < 0 || sx + x >= src.w) continue;
        si = ((sy + y) * src.w + sx + x) * 4; di = ((dy + y) * m.pw + dx + x) * 4; a = src.data[si + 3];
        if (a === 0) continue;
        if (a === 255) { m.px[di] = src.data[si]; m.px[di + 1] = src.data[si + 1]; m.px[di + 2] = src.data[si + 2]; m.px[di + 3] = 255; }
        else {
          ia = m.px[di + 3] * (255 - a) / 255;
          var oa = a + ia;
          m.px[di] = (src.data[si] * a + m.px[di] * ia) / oa; m.px[di + 1] = (src.data[si + 1] * a + m.px[di + 1] * ia) / oa;
          m.px[di + 2] = (src.data[si + 2] * a + m.px[di + 2] * ia) / oa; m.px[di + 3] = oa;
        }
      }
    }
    return { x: Math.max(0, dx), y: Math.max(0, dy), w: sw, h: sh };
  }

  /* ---------- grade ---------- */
  function setTile(ed, tx, ty, type) {
    var m = ed.map; if (tx < 0 || ty < 0 || tx >= m.wt || ty >= m.ht) return false;
    var i = ty * m.wt + tx, key = tx + ',' + ty;
    if (m.tiles[i] === type) return false;
    touchTile(ed, i); m.tiles[i] = type;
    if (type !== 4) delete m.warps[key];
    return true;
  }
  function setWarp(ed, tx, ty, w) {
    var m = ed.map; if (tx < 0 || ty < 0 || tx >= m.wt || ty >= m.ht) return;
    touchTile(ed, ty * m.wt + tx); m.tiles[ty * m.wt + tx] = 4; m.warps[tx + ',' + ty] = w;
  }
  function setSpawn(ed, tx, ty) {
    var m = ed.map; if (tx < 0 || ty < 0 || tx >= m.wt || ty >= m.ht) return;
    touchSpawn(ed); m.spawn = { x: tx, y: ty };
  }
  /* marca os quadradinhos cobertos por um retângulo em pixels */
  function markRect(ed, dx, dy, w, h, type) {
    var m = ed.map, T = m.T, tx0 = Math.floor(dx / T), ty0 = Math.floor(dy / T), tx1 = Math.floor((dx + w - 1) / T), ty1 = Math.floor((dy + h - 1) / T), x, y;
    for (y = ty0; y <= ty1; y++) for (x = tx0; x <= tx1; x++) setTile(ed, x, y, type);
  }

  /* ---------- tamanho do mapa ---------- */
  /* ax/ay: 0 = ancorar na esquerda/topo, 1 = centro, 2 = direita/base */
  function resize(ed, nwt, nht, ax, ay) {
    var m = ed.map;
    if (nwt < 1 || nht < 1 || nwt * m.T * nht * m.T > MAX_PIXELS) throw new Error('Tamanho inválido (máximo ~2048x2048 px)');
    if (nwt === m.wt && nht === m.ht) return false;
    ensureCur(ed);
    if (!ed.cur.state) { ed.cur.state = cloneState(m); ed.cur.bytes += stateBytes(ed.cur.state); }
    var offx = ax === 0 ? 0 : ax === 1 ? Math.floor((nwt - m.wt) / 2) : nwt - m.wt;
    var offy = ay === 0 ? 0 : ay === 1 ? Math.floor((nht - m.ht) / 2) : nht - m.ht;
    var n = createMap(nwt, nht, m.T, null), x, y, k, p, T = m.T;
    for (y = 0; y < m.ht; y++) for (x = 0; x < m.wt; x++) {
      var nx = x + offx, ny = y + offy;
      if (nx < 0 || ny < 0 || nx >= nwt || ny >= nht) continue;
      n.tiles[ny * nwt + nx] = m.tiles[y * m.wt + x];
      if (m.warps[x + ',' + y]) n.warps[nx + ',' + ny] = m.warps[x + ',' + y];
    }
    var ox = offx * T, oy = offy * T, row;
    for (y = 0; y < m.ph; y++) {
      if (y + oy < 0 || y + oy >= n.ph) continue;
      var sx0 = Math.max(0, -ox), sx1 = Math.min(m.pw, n.pw - ox);
      if (sx1 <= sx0) continue;
      n.px.set(m.px.subarray((y * m.pw + sx0) * 4, (y * m.pw + sx1) * 4), ((y + oy) * n.pw + sx0 + ox) * 4);
    }
    n.spawn = (m.spawn && m.spawn.x + offx >= 0 && m.spawn.y + offy >= 0 && m.spawn.x + offx < nwt && m.spawn.y + offy < nht) ? { x: m.spawn.x + offx, y: m.spawn.y + offy } : null;
    n.mato = m.mato;
    ed.map = n; return true;
  }
  /* garante que cabe um retângulo em pixels (cresce para direita/baixo, arredondando para quadradinhos) */
  function ensureFits(ed, w, h) {
    var m = ed.map, T = m.T, nwt = Math.max(m.wt, Math.ceil(w / T)), nht = Math.max(m.ht, Math.ceil(h / T));
    if (nwt === m.wt && nht === m.ht) return false;
    return resize(ed, nwt, nht, 0, 0);
  }

  /* ---------- salvar / abrir ---------- */
  function tilesToRows(m) {
    var rows = [], x, y, s;
    for (y = 0; y < m.ht; y++) { s = ''; for (x = 0; x < m.wt; x++) s += TYPE_CHARS.charAt(m.tiles[y * m.wt + x]); rows.push(s); }
    return rows;
  }
  function toJSON(m, nome, imagem, dataUrl) {
    var entradas = [], k, p, w, r;
    for (k in m.warps) { p = k.split(','); w = m.warps[k]; entradas.push({ x: +p[0], y: +p[1], destino: w.destino, dx: w.dx, dy: w.dy }); }
    entradas.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    r = { formato: 'valkmap', versao: 1, nome: nome, tile: m.T, largura: m.wt, altura: m.ht, imagem: imagem,
      grade: tilesToRows(m), inicio: m.spawn ? { x: m.spawn.x, y: m.spawn.y } : null, entradas: entradas,
      mato: { taxa: m.mato.taxa, valkemon: m.mato.lista } };
    if (dataUrl) r.imagemDados = dataUrl;
    return r;
  }
  /* reconstrói o mapa a partir do JSON + pixels já decodificados (rgba, pw, ph) */
  function fromJSON(j, rgba, pw, ph) {
    if (!j || j.formato !== 'valkmap') throw new Error('Arquivo não é um mapa do editor');
    var m = createMap(j.largura, j.altura, j.tile, null), x, y, c;
    for (y = 0; y < ph && y < m.ph; y++) m.px.set(rgba.subarray(y * pw * 4, (y * pw + Math.min(pw, m.pw)) * 4), y * m.pw * 4);
    for (y = 0; y < j.altura; y++) for (x = 0; x < j.largura; x++) {
      c = TYPE_CHARS.indexOf((j.grade[y] || '').charAt(x)); m.tiles[y * m.wt + x] = c < 0 ? 0 : c;
    }
    (j.entradas || []).forEach(function (e) { m.warps[e.x + ',' + e.y] = { destino: e.destino || '', dx: e.dx | 0, dy: e.dy | 0 }; m.tiles[e.y * m.wt + e.x] = 4; });
    m.spawn = j.inicio ? { x: j.inicio.x, y: j.inicio.y } : null;
    if (j.mato) m.mato = { taxa: j.mato.taxa | 0, lista: j.mato.valkemon || [] };
    return m;
  }

  var api = { MAX_PIXELS: MAX_PIXELS, createMap: createMap, createEditor: createEditor, begin: begin, commit: commit, undo: undo, redo: redo,
    getPx: getPx, brush: brush, line: line, fill: fill, stamp: stamp, setTile: setTile, setWarp: setWarp, setSpawn: setSpawn, markRect: markRect,
    resize: resize, ensureFits: ensureFits, toJSON: toJSON, fromJSON: fromJSON, tilesToRows: tilesToRows, pack: pack };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ValkEdCore = api;
})(typeof window !== 'undefined' ? window : this);
