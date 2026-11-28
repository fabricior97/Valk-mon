/* Valkémon - núcleo do mundo 3D (sem WebGL): leitor de GLB + colisões + altura do chão.
 * Eixos do mapa: X leste-oeste, Y norte-sul, Z para cima. 1 passo = 2 unidades.
 */
(function (root) {
  'use strict';

  /* ---------- leitor de GLB ---------- */
  function parseGLB(buf) {
    var dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Arquivo nao e GLB');
    var jl = dv.getUint32(12, true);
    var json = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(buf, 20, jl)));
    var bo = 20 + jl, bl = dv.getUint32(bo, true);
    var bin = bo + 8;
    function view(i) { var v = json.bufferViews[i]; return { off: bin + (v.byteOffset || 0), len: v.byteLength }; }
    function floats(ai) {
      var a = json.accessors[ai], v = view(a.bufferView), n = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[a.type];
      return new Float32Array(buf.slice(v.off + (a.byteOffset || 0), v.off + (a.byteOffset || 0) + n * 4));
    }
    var mats = json.materials.map(function (m) {
      var p = m.pbrMetallicRoughness || {}, t = p.baseColorTexture;
      return { name: m.name, color: p.baseColorFactor || [1, 1, 1, 1], orig: (m.extras && m.extras.baseColorOriginal) || p.baseColorFactor,
               tex: t ? json.textures[t.index].source : -1, rough: p.roughnessFactor };
    });
    var images = (json.images || []).map(function (im) {
      var v = view(im.bufferView); return new Uint8Array(buf.slice(v.off, v.off + v.len));
    });
    var meshes = [];
    json.nodes.forEach(function (nd) {
      if (nd.mesh === undefined) return;
      var m = json.meshes[nd.mesh];
      m.primitives.forEach(function (p) {
        var pos = floats(p.attributes.POSITION), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (var i = 0; i < pos.length; i += 3) for (var k = 0; k < 3; k++) {
          if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k];
        }
        meshes.push({ name: nd.name || m.name, mat: p.material, pos: pos,
                      nrm: p.attributes.NORMAL !== undefined ? floats(p.attributes.NORMAL) : null,
                      uv: p.attributes.TEXCOORD_0 !== undefined ? floats(p.attributes.TEXCOORD_0) : null,
                      min: mn, max: mx });
      });
    });
    var extras = (json.scenes[0] && json.scenes[0].extras) || {};
    return { materials: mats, images: images, meshes: meshes, extras: extras };
  }

  /* ---------- colisoes ---------- */
  function box(a, b) { return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }; }
  function mbox(m) { return { x0: m.min[0], y0: m.min[1], x1: m.max[0], y1: m.max[1] }; }

  function buildWorld(data) {
    var groups = {}, solids = [], floors = [], planks = [], lake = null;
    function addGroup(key, m) { var b = mbox(m); groups[key] = groups[key] ? box(groups[key], b) : b; }
    data.meshes.forEach(function (m) {
      var n = m.name;
      if (m.min[2] > 1.3) return;                         /* telhados, lampadas, topo do portal: acima da cabeca */
      if (/^Casa_protagonista_/.test(n)) addGroup('casa1', m);
      else if (/^Casa_secundaria_/.test(n)) addGroup('casa2', m);
      else if (/^Centro_Valkemon_/.test(n)) addGroup('centro', m);
      else if (/^Mercado_/.test(n)) addGroup('mercado', m);
      else if (/^Cerca_jardim_esquerda/.test(n)) addGroup('cercaE', m);
      else if (/^Cerca_jardim_direita/.test(n)) addGroup('cercaD', m);
      else if (/^Tronco_/.test(n) || /^Poste_base/.test(n) || /^Pilar_ponte/.test(n) || /^Portal_saida_pilar/.test(n)) solids.push(mbox(m));
      else if (/^Lago/.test(n)) lake = mbox(m);
      else if (/^Tabua_ponte/.test(n)) { planks.push(mbox(m)); floors.push({ b: mbox(m), z: m.max[2] }); }
      else if (/^(Terreno_grama|Caminho_|Portal_saida_base)/.test(n)) floors.push({ b: mbox(m), z: m.max[2] });
    });
    Object.keys(groups).forEach(function (k) { solids.push(groups[k]); });
    var plankBox = null; planks.forEach(function (p) { plankBox = plankBox ? box(plankBox, p) : p; });
    var ex = data.extras || {};
    return {
      solids: solids, floors: floors, lake: lake, bridge: plankBox,
      spawn: ex.player_spawn ? { x: ex.player_spawn[0], y: ex.player_spawn[1] } : { x: 0, y: -0.2 },
      bounds: { x0: -9.6, y0: -9.6, x1: 9.6, y1: 9.6 }
    };
  }

  function circleHitsBox(x, y, r, b) {
    var cx = Math.max(b.x0, Math.min(x, b.x1)), cy = Math.max(b.y0, Math.min(y, b.y1));
    var dx = x - cx, dy = y - cy; return dx * dx + dy * dy < r * r;
  }
  function blocked(W, x, y, r) {
    var B = W.bounds; if (x < B.x0 || x > B.x1 || y < B.y0 || y > B.y1) return true;
    for (var i = 0; i < W.solids.length; i++) if (circleHitsBox(x, y, r, W.solids[i])) return true;
    if (W.lake && circleHitsBox(x, y, r * 0.5, W.lake)) {           /* agua: so da para andar sobre as tabuas da ponte */
      var p = W.bridge, m = 0.12;
      if (!(p && x > p.x0 - m && x < p.x1 + m && y > p.y0 + m && y < p.y1 - m)) return true;
    }
    return false;
  }
  /* move com deslize nas paredes (testa X e Y separados) */
  function move(W, pos, dx, dy, r) {
    var nx = pos.x + dx, ny = pos.y + dy;
    if (!blocked(W, nx, pos.y, r)) pos.x = nx;
    if (!blocked(W, pos.x, ny, r)) pos.y = ny;
    return pos;
  }
  function floorAt(W, x, y) {
    var z = 0.2;
    for (var i = 0; i < W.floors.length; i++) {
      var f = W.floors[i], b = f.b;
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && f.z > z) z = f.z;
    }
    return z;
  }

  var api = { parseGLB: parseGLB, buildWorld: buildWorld, blocked: blocked, move: move, floorAt: floorAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ValkCore = api;
})(typeof window !== 'undefined' ? window : this);
