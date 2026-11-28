/* Valkémon - som (WebAudio, sem arquivos): musica de fundo (audio/tema.mp3) + efeitos do menu.
 * API: VAudio.setSound(on), VAudio.setVolume(0..1), VAudio.blip(), VAudio.select(), VAudio.unlock()
 */
(function () {
  'use strict';
  var ctx = null, master = null, soundOn = true, volume = 0.7;
  /* musica do jogo: audio/tema.mp3 (Symphony of the Traveler Across the Land) */
  var bgm = new Audio('audio/tema.mp3'); bgm.loop = true; bgm.preload = 'auto';

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.connect(ctx.destination);
    apply();
    return ctx;
  }
  function apply() {
    if (master) master.gain.value = soundOn ? volume * 0.5 : 0;
    bgm.volume = volume;
    if (!soundOn) bgm.pause(); else if (started && !document.hidden) bgm.play().catch(function () {});
  }
  var started = false;

  function tone(freq, start, dur, type, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.15, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master);
    o.start(start); o.stop(start + dur + 0.02);
  }

  function startMusic() { started = true; if (soundOn) bgm.play().catch(function () {}); }

  window.VAudio = {
    unlock: function () {
      if (ensure() && ctx.state === 'suspended') ctx.resume();
      if (!started) startMusic();
    },
    setSound: function (on) { soundOn = !!on; apply(); },
    setVolume: function (v) { volume = Math.max(0, Math.min(1, v)); apply(); },
    blip: function () { if (ensure() && soundOn) tone(880, ctx.currentTime, 0.06, 'square', 0.12); },
    select: function () {
      if (!ensure() || !soundOn) return;
      var t = ctx.currentTime; tone(988, t, 0.07, 'square', 0.14); tone(1319, t + 0.07, 0.12, 'square', 0.14);
    }
  };
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { bgm.pause(); if (ctx) ctx.suspend(); }
    else { if (ctx) ctx.resume(); if (started && soundOn) bgm.play().catch(function () {}); }
  });
})();
