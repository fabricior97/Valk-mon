/* Valkémon Sun and Moon - v0.2 - tela inicial (igual a imagem de referencia)
 * Fundo = img/title.png. Menu e caixa de texto sao HTML de verdade por cima.
 * "Jogar" abre o mundo 3D explorável (js/world.js).
 */
(function () {
  'use strict';

  /* escala da interface (palco 16:9) */
  function fit() {
    document.documentElement.style.setProperty('--u', Math.min(window.innerWidth / 100, window.innerHeight / 56.25) + 'px');
  }
  window.addEventListener('resize', fit); fit();

  /* dialogo (maquina de escrever) */
  var dtext = document.getElementById('dtext'), caret = document.getElementById('caret'), dTimer = null;
  function say(msg) {
    clearTimeout(dTimer); dtext.textContent = ''; caret.className = '';
    var i = 0;
    (function step() {
      dtext.textContent = msg.slice(0, ++i);
      if (i < msg.length) dTimer = setTimeout(step, 28); else caret.className = 'on';
    })();
  }
  /* tela de carregamento: espera 1 volta do GIF (3,1 s) e a imagem de fundo */
  var loading = document.getElementById('loading'), bg = document.getElementById('bg');
  var t0 = Date.now(), MIN = 3100, started = false;
  function ready() {
    if (started) return; started = true;
    setTimeout(function () {
      loading.classList.add('hide');
      setTimeout(function () { loading.style.display = 'none'; say('Bem-vindo ao mundo de Valkémon!'); }, 450);
    }, Math.max(0, MIN - (Date.now() - t0)));
  }
  if (bg.complete && bg.naturalWidth) ready();
  else { bg.addEventListener('load', ready); bg.addEventListener('error', ready); }

  /* menu: toque / deslizar deixa a opcao AZUL */
  var menu = document.getElementById('menu');
  var items = Array.prototype.slice.call(menu.querySelectorAll('li'));
  var cur = 0, pressed = false;

  function setSel(i, blue) {
    if (blue && i !== cur && window.VAudio) VAudio.blip();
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
  function worldOpen() { return !!(window.ValkWorld && ValkWorld.isRunning && ValkWorld.isRunning()); }
  function activate(i) {
    var act = items[i].getAttribute('data-act');
    if (window.VAudio) VAudio.select();
    if (act === 'play') {
      if (window.ValkWorld) ValkWorld.start();
      else say('Em breve: sua aventura em Valkémon começa aqui!');
    }
    else if (act === 'options') openSettings();
    else {
      say('Até a próxima, treinador!');
      setTimeout(function () { if (window.Android && window.Android.exit) window.Android.exit(); }, 1100);
    }
  }
  /* ao voltar do mundo 3D pelo botao Menu */
  window.ValkOnWorldExit = function () { setSel(cur, false); say('Bem-vindo ao mundo de Valkémon!'); };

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
    if (worldOpen()) return;                       /* no mundo 3D o teclado controla o personagem */
    if (!panel.classList.contains('hidden')) { if (e.key === 'Escape') document.getElementById('optClose').click(); return; }
    if (e.key === 'ArrowDown') { setSel((cur + 1) % items.length, true); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { setSel((cur + items.length - 1) % items.length, true); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === ' ') { setSel(cur, true); activate(cur); e.preventDefault(); }
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- Configuracoes (salvas no aparelho) ---------- */
  var cfg = { shader: true, sound: true, volume: 70 };
  try { var sv = JSON.parse(localStorage.getItem('valkemon_cfg') || 'null'); if (sv) for (var k in sv) cfg[k] = sv[k]; } catch (_) {}
  function save() { try { localStorage.setItem('valkemon_cfg', JSON.stringify(cfg)); } catch (_) {} }

  var panel = document.getElementById('settings');
  var bShader = document.getElementById('optShader'), bSound = document.getElementById('optSound');
  var rVol = document.getElementById('optVolume'), vVal = document.getElementById('volVal');

  function applyCfg() {
    var on = window.VShader ? VShader.setEnabled(cfg.shader) : false;
    bShader.textContent = cfg.shader ? (on ? 'LIGADO' : 'SEM SUPORTE') : 'DESLIGADO';
    bShader.classList.toggle('off', !cfg.shader);
    bSound.textContent = cfg.sound ? 'LIGADO' : 'DESLIGADO';
    bSound.classList.toggle('off', !cfg.sound);
    rVol.value = cfg.volume; vVal.textContent = cfg.volume;
    if (window.VAudio) { VAudio.setSound(cfg.sound); VAudio.setVolume(cfg.volume / 100); }
  }
  function openSettings() { panel.classList.remove('hidden'); say('Ajuste o shader, o som e o volume.'); }
  bShader.addEventListener('click', function () { cfg.shader = !cfg.shader; save(); applyCfg(); VAudio.blip(); });
  bSound.addEventListener('click', function () { cfg.sound = !cfg.sound; save(); applyCfg(); VAudio.blip(); });
  rVol.addEventListener('input', function () { cfg.volume = +rVol.value; vVal.textContent = cfg.volume; VAudio.setVolume(cfg.volume / 100); });
  rVol.addEventListener('change', function () { save(); VAudio.blip(); });
  document.getElementById('optClose').addEventListener('click', function () {
    panel.classList.add('hidden'); VAudio.select(); say('Bem-vindo ao mundo de Valkémon!');
  });
  /* o navegador so libera o audio depois do primeiro toque */
  window.addEventListener('pointerdown', function () { if (window.VAudio) VAudio.unlock(); }, true);
  window.addEventListener('keydown', function () { if (window.VAudio) VAudio.unlock(); }, true);
  applyCfg();

  setSel(0, false);
})();
