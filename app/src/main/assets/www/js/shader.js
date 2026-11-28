/* Valkémon - Shader "4k resolution (xBRLv Quality)" via WebGL.
 * Desenha a imagem de fundo (img/title.png) num <canvas> passando pelo shader.
 * O mesmo arquivo .glsl e compilado como VERTEX e como FRAGMENT (igual ao Apexme).
 * API: VShader.setEnabled(true/false)
 * CORRECAO: a imagem original NUNCA e escondida. Se o shader sair em branco/preto,
 * ele se desliga sozinho e a tela inicial continua aparecendo.
 */
(function () {
  'use strict';
  var canvas, gl, prog, tex, img, ok = false, enabled = false, loc = {}, broken = false;

  function compile(type, define) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, '#define ' + define + '\n' + window.SHADER_4K);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(sh)); return null; }
    return sh;
  }

  function init() {
    canvas = document.getElementById('fx');
    img = document.getElementById('bg');
    try { gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false }) || canvas.getContext('experimental-webgl'); } catch (e) { gl = null; }
    if (!gl || !window.SHADER_4K) return;
    var vs = compile(gl.VERTEX_SHADER, 'VERTEX'), fs = compile(gl.FRAGMENT_SHADER, 'FRAGMENT');
    if (!vs || !fs) return;
    prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'a_position');
    gl.bindAttribLocation(prog, 1, 'a_texcoord0');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return; }
    gl.useProgram(prog);
    loc.sampler = gl.getUniformLocation(prog, 'sampler0');
    loc.texel = gl.getUniformLocation(prog, 'u_texelDelta');
    loc.pixel = gl.getUniformLocation(prog, 'u_pixelDelta');

    var pos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pos);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    var uv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    ok = true;

    if (img.complete && img.naturalWidth) upload(); else img.addEventListener('load', upload);
    window.addEventListener('resize', draw);
  }

  var uploaded = false;
  function upload() {
    if (!ok) return;
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      uploaded = true;
    } catch (e) { console.warn(e); fail(); return; }
    draw();
  }

  function fail() {
    broken = true; enabled = false;
    if (canvas) canvas.style.display = 'none';
    if (img) img.style.visibility = 'visible';
  }

  /* confere se o shader realmente pintou algo (nao transparente / nao preto) */
  function looksBlank(w, h) {
    try {
      var px = new Uint8Array(4), pts = [[.25, .25], [.5, .5], [.75, .75], [.5, .2], [.2, .6]];
      for (var i = 0; i < pts.length; i++) {
        gl.readPixels(Math.floor(w * pts[i][0]), Math.floor(h * pts[i][1]), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (px[3] > 0 && (px[0] + px[1] + px[2]) > 12) return false;
      }
      return true;
    } catch (e) { return false; }
  }

  function draw() {
    if (!ok || !uploaded || !enabled || broken) return;
    var dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc.sampler, 0);
    gl.uniform2f(loc.texel, 1 / img.naturalWidth, 1 / img.naturalHeight);
    gl.uniform2f(loc.pixel, 1 / w, 1 / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (looksBlank(w, h)) fail();
  }

  window.VShader = {
    supported: function () { return ok && !broken; },
    setEnabled: function (on) {
      enabled = !!on && ok && !broken;
      if (canvas) canvas.style.display = enabled ? 'block' : 'none';
      if (img) img.style.visibility = 'visible'; /* a imagem original fica sempre embaixo */
      draw();
      return enabled;
    }
  };
  init();
})();
