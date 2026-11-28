/* Valkémon - mundo explorável em diorama pixel art (WebGL puro, sem bibliotecas).
 * Chão, barrancos de terra, água e todos os objetos vêm do ATLAS (js/atlas_data.js).
 * Prédios, árvores, cercas, postes etc. são sprites "em pé" (billboards) desenhados com
 * teste de profundidade; câmera elevada FIXA, mais afastada, seguindo o personagem.
 * Layout e colisões: js/world_core.js.
 */
(function () {
  'use strict';
  var C = window.ValkCore;

  /* ---------- parametros ---------- */
  /* dist = distancia da camera (maior = mapa mais inteiro na tela, personagem menor).
     lim  = limites do alvo da camera (centro da ilha) para nao mostrar o vazio. */
  var CAM = { pitchDeg: 50, dist: 14.5, fovDeg: 42, lookUp: 0, follow: 5, lim: { x0: 10.5, x1: 13.5, y0: 3.6, y1: 5.6 } };
  var PLAYER = { r: 0.2, walk: 2.3, run: 4.1, hh: 1.0 };
  var BG = [0.06, 0.07, 0.11];                       /* fundo escuro ao redor da ilha */
  var WATER_Z = -0.3, ISLAND_DEPTH = 1.0, SHORE_DEPTH = 0.35;
  var CELL = { w: 112, h: 160 }, ATLAS = { w: 560, h: 480 };
  var FR = { /* [coluna, linha] no atlas do personagem */
    idle_front: [0, 0], idle_back: [1, 0], idle_side: [3, 0], walk_front: [4, 0], walk_back: [0, 1],
    walk_s1: [1, 1], walk_s2: [2, 1], walk_s3: [3, 1], run_front: [4, 1], run_back: [0, 2], run_sa: [1, 2], run_sb: [2, 2]
  };

  var root, cv, gl, started = false, loaded = false, running = false, raf = 0, lastT = 0;
  var progA, progW, progS, progH, progHS, W, sprTex, atlasTex, waterTex, quadBuf, loc = {};
  var terrain = null, bills = null, shadows = null, water = null;
  var player = { x: 0, y: 0, z: 0, dir: 'front', moving: false, run: false, t: 0 };
  var cam = { x: 0, y: 0, z: 0 }, keys = {}, stick = { x: 0, y: 0, id: null, cx: 0, cy: 0 }, toastT = 0;

  /* ---------- matrizes ---------- */
  function persp(fovy, asp, n, f) {
    var t = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m;
  }
  function norm(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function lookAt(e, t, up) {
    var f = norm([t[0] - e[0], t[1] - e[1], t[2] - e[2]]), s = norm(cross(f, up)), u = cross(s, f), m = new Float32Array(16);
    m[0] = s[0]; m[4] = s[1]; m[8] = s[2]; m[1] = u[0]; m[5] = u[1]; m[9] = u[2];
    m[2] = -f[0]; m[6] = -f[1]; m[10] = -f[2]; m[12] = -dot(s, e); m[13] = -dot(u, e); m[14] = dot(f, e); m[15] = 1; return m;
  }
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    } return o;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- shaders ---------- */
  /* chao, barrancos e sprites do atlas (a_sh = sombreamento do vertice) */
  var VS_A = 'attribute vec3 a_pos;attribute vec2 a_uv;attribute float a_sh;uniform mat4 u_vp;varying vec2 v_uv;varying float v_sh;' +
    'void main(){v_uv=a_uv;v_sh=a_sh;gl_Position=u_vp*vec4(a_pos,1.0);}';
  var FS_A = 'precision mediump float;varying vec2 v_uv;varying float v_sh;uniform sampler2D u_tex;uniform float u_cut;' +
    'void main(){vec4 c=texture2D(u_tex,v_uv);if(c.a<u_cut)discard;gl_FragColor=vec4(c.rgb*v_sh,1.0);}';
  /* agua (animada) */
  var VS_W = 'attribute vec3 a_pos;attribute vec3 a_nrm;attribute vec2 a_uv;uniform mat4 u_vp;varying vec2 v_uv;' +
    'void main(){v_uv=a_uv;gl_Position=u_vp*vec4(a_pos,1.0);}';
  var FS_W = 'precision mediump float;varying vec2 v_uv;uniform sampler2D u_tex;uniform vec2 u_scroll;' +
    'void main(){vec2 s=v_uv+u_scroll;vec4 a=texture2D(u_tex,s);vec4 b=texture2D(u_tex,s*1.0+vec2(0.37,0.21)-u_scroll*2.0);' +
    'gl_FragColor=vec4(mix(a.rgb,b.rgb,0.28)*0.97,1.0);}';
  /* personagem (sprite) */
  var VS_S = 'attribute vec2 a_c;uniform mat4 u_vp;uniform vec3 u_foot;uniform vec3 u_right;uniform vec3 u_up;uniform vec2 u_size;uniform vec4 u_rect;uniform float u_flip;varying vec2 v_uv;' +
    'void main(){vec3 p=u_foot+u_right*(a_c.x-0.5)*u_size.x+u_up*a_c.y*u_size.y;gl_Position=u_vp*vec4(p,1.0);' +
    'float ux=mix(a_c.x,1.0-a_c.x,u_flip);v_uv=vec2(u_rect.x+ux*u_rect.z,u_rect.y+(1.0-a_c.y)*u_rect.w);}';
  var FS_S = 'precision mediump float;varying vec2 v_uv;uniform sampler2D u_tex;void main(){vec4 c=texture2D(u_tex,v_uv);if(c.a<0.45)discard;gl_FragColor=vec4(c.rgb,1.0);}';
  /* sombra do personagem */
  var VS_H = 'attribute vec2 a_c;uniform mat4 u_vp;uniform vec3 u_foot;uniform float u_r;varying vec2 v_c;' +
    'void main(){v_c=a_c;gl_Position=u_vp*vec4(u_foot+vec3(a_c.x*u_r,a_c.y*u_r*0.75,0.0),1.0);}';
  var FS_H = 'precision mediump float;varying vec2 v_c;void main(){float a=0.38*(1.0-smoothstep(0.35,1.0,length(v_c)));gl_FragColor=vec4(0.0,0.0,0.05,a);}';
  /* sombras suaves dos objetos (todas num buffer so) */
  var VS_HS = 'attribute vec3 a_pos;attribute vec2 a_c;uniform mat4 u_vp;varying vec2 v_c;void main(){v_c=a_c;gl_Position=u_vp*vec4(a_pos,1.0);}';

  function mkProg(vs, fs, attribs) {
    function sh(t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }
    var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    attribs.forEach(function (a, i) { gl.bindAttribLocation(p, i, a); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
  }
  function U(p, n) { return gl.getUniformLocation(p, n); }
  function attribs(n) { for (var i = 0; i < 3; i++) { if (i < n) gl.enableVertexAttribArray(i); else gl.disableVertexAttribArray(i); } }

  /* ---------- texturas ---------- */
  function texFromImg(img, wrap) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    var pot = (img.width & (img.width - 1)) === 0 && (img.height & (img.height - 1)) === 0;
    if (pot) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var w = (pot && wrap === 'repeat') ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    return t;
  }
  function loadImg(src) {
    return new Promise(function (ok, err) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { err(new Error('imagem')); }; i.src = src; });
  }
  function mkBuf(arr) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); return b; }

  /* ---------- montagem da cena (a partir do layout) ---------- */
  function hash(x, y) { return (((x * 73856093) ^ (y * 19349663)) >>> 0); }
  var GRASS = ['gA', 'gA', 'gA', 'gC', 'gA', 'gD', 'gA', 'gC'], STONE = ['st1', 'st2', 'st3', 'st1', 'st2'];
  var BUILD = { centro: 1, casa: 1, mercado: 1 };

  function buildScene(img) {
    var R = window.VALK_ATLAS_RECTS, AW = img.width, AH = img.height, g = W.grid, X = g[0].length, Y = g.length, x, y;
    atlasTex = texFromImg(img);
    /* agua: tile repetido (64x64) */
    var wc = document.createElement('canvas'); wc.width = wc.height = 64;
    var wr = R.water; wc.getContext('2d').drawImage(img, wr.x, wr.y, wr.w, wr.h, 0, 0, 64, 64);
    waterTex = texFromImg(wc, 'repeat');

    function uvT(r) { var i = 0.5; return [(r.x + i) / AW, (r.y + i) / AH, (r.x + r.w - i) / AW, (r.y + r.h - i) / AH]; }
    /* quad: A=baixo-esq, B=baixo-dir, C=cima-dir, D=cima-esq (vistos de fora); uv = [u0,v0(topo),u1,v1(base)] */
    function quad(out, A, B, Cc, D, u0, v0, u1, v1, sh) {
      function P(p, u, v) { out.push(p[0], p[1], p[2], u, v, sh); }
      P(A, u0, v1); P(B, u1, v1); P(Cc, u1, v0); P(A, u0, v1); P(Cc, u1, v0); P(D, u0, v0);
    }

    /* chao (um quadradinho por celula) + barrancos */
    var T = [], wat = [];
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
      if (t === 'w' || t === 'p') {                               /* agua (tambem sob o deque) */
        wat.push(x, y, WATER_Z, 0, 0, 1, x * 0.5, y * 0.5, x + 1, y, WATER_Z, 0, 0, 1, (x + 1) * 0.5, y * 0.5, x + 1, y + 1, WATER_Z, 0, 0, 1, (x + 1) * 0.5, (y + 1) * 0.5,
                 x, y, WATER_Z, 0, 0, 1, x * 0.5, y * 0.5, x + 1, y + 1, WATER_Z, 0, 0, 1, (x + 1) * 0.5, (y + 1) * 0.5, x, y + 1, WATER_Z, 0, 0, 1, x * 0.5, (y + 1) * 0.5);
      }
      if (t === 'w') continue;
      var u = uvT(R[tileFor(t, x, y)]);
      quad(T, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], u[0], u[1], u[2], u[3], 1);
      if (!land(t)) continue;
      /* faces de barranco onde a ilha acaba ou encontra a agua */
      var cu = uvT(R.cliff), nb = [[0, -1, 0.88], [0, 1, 0.72], [-1, 0, 0.78], [1, 0, 0.78]];
      for (var d = 0; d < 4; d++) {
        var nx = x + nb[d][0], ny = y + nb[d][1], out = (nx < 0 || ny < 0 || nx >= X || ny >= Y), tn = out ? null : g[ny][nx];
        if (!out && tn !== 'w') continue;
        var hh = out ? ISLAND_DEPTH : (WATER_Z < 0 ? -WATER_Z + 0.05 : SHORE_DEPTH), vb = cu[1] + (cu[3] - cu[1]) * (out ? 1 : 0.5), z = -hh, sh = nb[d][2];
        if (d === 0) quad(T, [x, y, z], [x + 1, y, z], [x + 1, y, 0], [x, y, 0], cu[0], cu[1], cu[2], vb, sh);
        else if (d === 1) quad(T, [x + 1, y + 1, z], [x, y + 1, z], [x, y + 1, 0], [x + 1, y + 1, 0], cu[0], cu[1], cu[2], vb, sh);
        else if (d === 2) quad(T, [x, y + 1, z], [x, y, z], [x, y, 0], [x, y + 1, 0], cu[0], cu[1], cu[2], vb, sh);
        else quad(T, [x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, 0], [x + 1, y, 0], cu[0], cu[1], cu[2], vb, sh);
      }
    }
    terrain = { vb: mkBuf(T), n: T.length / 6 };
    water = { vb: mkBuf(wat), n: wat.length / 8 };

    /* sprites em pe: plano perpendicular a camera (sempre igual a arte pintada) */
    var ph = CAM.pitchDeg * Math.PI / 180, upY = Math.sin(ph), upZ = Math.cos(ph), B = [], S = [];
    W.objs.forEach(function (o) {
      var r = R[o.n]; if (!r) return;
      var w = r.sw * o.s, h = r.sh * o.s, u0 = r.x / AW, v0 = r.y / AH, u1 = (r.x + r.w) / AW, v1 = (r.y + r.h) / AH;
      var bl = [o.x - w / 2, o.y, 0], br = [o.x + w / 2, o.y, 0], tl = [bl[0], o.y + upY * h, upZ * h], tr = [br[0], o.y + upY * h, upZ * h];
      quad(B, bl, br, tr, tl, u0, v0, u1, v1, 1);
      if (o.sh) {                                                /* sombra suave no chao */
        var rx, ry, cy;
        if (BUILD[o.n]) { rx = w * 0.5; ry = 0.55; cy = o.y + 0.25; }
        else if (/^(tree|pine)/.test(o.n)) { rx = w * 0.36; ry = rx * 0.5; cy = o.y + 0.1; }
        else { rx = w * 0.55; ry = Math.max(0.12, rx * 0.5); cy = o.y + 0.05; }
        var z = 0.02, cs = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
        cs.forEach(function (c) { S.push(o.x + c[0] * rx, cy + c[1] * ry, z, c[0], c[1]); });
      }
    });
    bills = { vb: mkBuf(B), n: B.length / 6 };
    shadows = { vb: mkBuf(S), n: S.length / 5 };
  }

  function loadWorld() {
    W = C.buildWorld();
    var jobs = [loadImg(window.VALK_ATLAS_PNG).then(buildScene)];
    jobs.push(loadImg(window.VALK_PLAYER_PNG).then(function (img) {
      sprTex = texFromImg(img); gl.bindTexture(gl.TEXTURE_2D, sprTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }));
    return Promise.all(jobs);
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
  function camLimits() {
    var L = CAM.lim; cam.x = clamp(cam.x, L.x0, L.x1); cam.y = clamp(cam.y, L.y0, L.y1);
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
    cam.x += (player.x - cam.x) * f; cam.y += (player.y - cam.y) * f; cam.z = 0;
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
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  function drawA(buf, cut, vp) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.vb);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
    gl.uniform1f(loc.a_cut, cut); gl.drawArrays(gl.TRIANGLES, 0, buf.n);
  }
  function draw(time) {
    resize(); gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(BG[0], BG[1], BG[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var ph = CAM.pitchDeg * Math.PI / 180, tgt = [cam.x, cam.y, cam.z + CAM.lookUp];
    var eye = [tgt[0], tgt[1] - CAM.dist * Math.cos(ph), tgt[2] + CAM.dist * Math.sin(ph)];
    var vp = mul(persp(CAM.fovDeg * Math.PI / 180, cv.width / cv.height, 1.0, 70), lookAt(eye, tgt, [0, 0, 1]));
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);

    /* 1) chao + barrancos */
    gl.useProgram(progA); gl.uniformMatrix4fv(loc.a_vp, false, vp); gl.uniform1i(loc.a_tex, 0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    attribs(3); drawA(terrain, 0.0, vp);

    /* 2) agua com leve animacao */
    gl.useProgram(progW); gl.uniformMatrix4fv(loc.w_vp, false, vp); gl.uniform1i(loc.w_tex, 0); gl.bindTexture(gl.TEXTURE_2D, waterTex);
    gl.uniform2f(loc.w_scr, time * 0.000035, Math.sin(time * 0.0007) * 0.02 + time * 0.00002);
    gl.bindBuffer(gl.ARRAY_BUFFER, water.vb);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.drawArrays(gl.TRIANGLES, 0, water.n);

    /* 3) sombras suaves dos objetos */
    gl.useProgram(progHS); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.uniformMatrix4fv(loc.hs_vp, false, vp); attribs(2); gl.bindBuffer(gl.ARRAY_BUFFER, shadows.vb);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.drawArrays(gl.TRIANGLES, 0, shadows.n);

    /* sombra do personagem */
    var fr = spriteFrame(), fz = player.z + 0.03;
    gl.useProgram(progH); attribs(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf.sh); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(loc.h_vp, false, vp); gl.uniform3f(loc.h_foot, player.x, player.y, fz); gl.uniform1f(loc.h_r, 0.4 - fr.bob);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true); gl.disable(gl.BLEND);

    /* 4) prédios, árvores, cercas, postes, flores... (sprites do atlas) */
    gl.useProgram(progA); gl.uniformMatrix4fv(loc.a_vp, false, vp); gl.uniform1i(loc.a_tex, 0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    attribs(3); drawA(bills, 0.45, vp);

    /* 5) personagem: sprite no mesmo plano dos objetos (a profundidade acompanha os pes) */
    var fwd = norm([tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]]), right = norm(cross(fwd, [0, 0, 1])), up = cross(right, fwd);
    var hh = PLAYER.hh, ww = hh * CELL.w / CELL.h;
    gl.useProgram(progS); attribs(1); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf.sp); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(loc.s_vp, false, vp); gl.uniform3f(loc.s_foot, player.x, player.y, player.z + fr.bob);
    gl.uniform3fv(loc.s_right, right); gl.uniform3fv(loc.s_up, up); gl.uniform2f(loc.s_size, ww, hh);
    gl.uniform4f(loc.s_rect, fr.rc[0] * CELL.w / ATLAS.w, fr.rc[1] * CELL.h / ATLAS.h, CELL.w / ATLAS.w, CELL.h / ATLAS.h);
    gl.uniform1f(loc.s_flip, fr.flip); gl.uniform1i(loc.s_tex, 0); gl.bindTexture(gl.TEXTURE_2D, sprTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function loop(t) {
    if (!running) return;
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016); lastT = t;
    update(dt); draw(t); raf = requestAnimationFrame(loop);
  }

  /* ---------- API ---------- */
  function init() {
    root = document.getElementById('world'); cv = document.getElementById('wcanvas');
    gl = cv.getContext('webgl', { antialias: true, alpha: false }) || cv.getContext('experimental-webgl');
    if (!gl) throw new Error('WebGL indisponivel');
    progA = mkProg(VS_A, FS_A, ['a_pos', 'a_uv', 'a_sh']); progW = mkProg(VS_W, FS_W, ['a_pos', 'a_nrm', 'a_uv']);
    progS = mkProg(VS_S, FS_S, ['a_c']); progH = mkProg(VS_H, FS_H, ['a_c']); progHS = mkProg(VS_HS, FS_H, ['a_pos', 'a_c']);
    loc.a_vp = U(progA, 'u_vp'); loc.a_tex = U(progA, 'u_tex'); loc.a_cut = U(progA, 'u_cut');
    loc.w_vp = U(progW, 'u_vp'); loc.w_tex = U(progW, 'u_tex'); loc.w_scr = U(progW, 'u_scroll');
    loc.s_vp = U(progS, 'u_vp'); loc.s_foot = U(progS, 'u_foot'); loc.s_right = U(progS, 'u_right'); loc.s_up = U(progS, 'u_up');
    loc.s_size = U(progS, 'u_size'); loc.s_rect = U(progS, 'u_rect'); loc.s_flip = U(progS, 'u_flip'); loc.s_tex = U(progS, 'u_tex');
    loc.h_vp = U(progH, 'u_vp'); loc.h_foot = U(progH, 'u_foot'); loc.h_r = U(progH, 'u_r');
    loc.hs_vp = U(progHS, 'u_vp');
    quadBuf = { sp: gl.createBuffer(), sh: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf.sp); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf.sh); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    setupInput();
  }

  function start() {
    root = root || document.getElementById('world');
    root.classList.remove('hidden');
    function go() {
      player.x = W.spawn.x; player.y = W.spawn.y; player.z = C.floorAt(W, player.x, player.y); player.dir = 'front';
      cam.x = player.x; cam.y = player.y; cam.z = 0; camLimits();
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
