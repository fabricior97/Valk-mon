/* Valkémon - som (WebAudio, sem arquivos): musica de fundo chiptune + efeitos do menu.
 * API: VAudio.setSound(on), VAudio.setVolume(0..1), VAudio.blip(), VAudio.select(), VAudio.unlock()
 */
(function () {
  'use strict';
  var ctx = null, master = null, soundOn = true, volume = 0.7, musicTimer = null, step = 0;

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
  function apply() { if (master) master.gain.value = soundOn ? volume * 0.5 : 0; }

  function tone(freq, start, dur, type, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.15, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master);
    o.start(start); o.stop(start + dur + 0.02);
  }

  /* melodia simples em loop (Do maior, estilo GBA) */
  var N = { C4: 262, D4: 294, E4: 330, F4: 349, G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, G3: 196, A3: 220, F3: 175, C3: 131 };
  var mel = ['E5', 'D5', 'C5', 'G4', 'A4', 'C5', 'D5', 0, 'E5', 'G4', 'C5', 'D5', 'E5', 'D5', 'C5', 0];
  var bass = ['C3', 'C3', 'A3', 'A3', 'F3', 'F3', 'G3', 'G3'];
  function music() {
    if (!ctx || !soundOn) return;
    var t = ctx.currentTime + 0.05, s = step % 16;
    if (mel[s]) tone(N[mel[s]], t, 0.22, 'square', 0.07);
    if (s % 2 === 0) tone(N[bass[(s / 2) | 0]], t, 0.4, 'triangle', 0.18);
    step++;
  }
  function startMusic() { if (!musicTimer) musicTimer = setInterval(music, 250); }

  window.VAudio = {
    unlock: function () {
      if (!ensure()) return;
      if (ctx.state === 'suspended') ctx.resume();
      startMusic();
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
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });
})();
