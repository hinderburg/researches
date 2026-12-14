// Tiny WebAudio synth for feedback sounds (no assets). Starts on the first user gesture.
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var A = MP.Audio = { ctx: null, muted: false, last: {} };

  A.init = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    A.ctx = new AC();
    A.master = A.ctx.createGain();
    A.master.gain.value = 0.5;
    A.master.connect(A.ctx.destination);
  };

  function tone(type, f0, f1, dur, gain, delay) {
    var c = A.ctx, t = c.currentTime + (delay || 0);
    var o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(A.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, gain, freq) {
    var c = A.ctx, t = c.currentTime, n = Math.floor(c.sampleRate * dur);
    var buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq || 1200; g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(A.master);
    src.start(t);
  }

  A.play = function (name, owner) {
    if (A.muted || !A.ctx || A.ctx.state !== 'running') return;
    var now = A.ctx.currentTime;
    if (A.last[name] && now - A.last[name] < 0.04) return;
    A.last[name] = now;
    var hi = owner === 0 ? 1 : owner === 1 ? 0.8 : 1.2;
    switch (name) {
      case 'bounce': tone('sine', 660 * hi, 520 * hi, 0.12, 0.18); break;
      case 'wall': tone('triangle', 260, 220, 0.06, 0.05); break;
      case 'capture': tone('sine', 180, 420, 0.35, 0.16); break;
      case 'release': tone('sawtooth', 300, 900, 0.22, 0.07); tone('sine', 600, 1200, 0.2, 0.1); break;
      case 'spawn': tone('sine', 440, 470, 0.25, 0.05); break;
      case 'place': tone('sine', 880 * hi, 880 * hi, 0.1, 0.1); tone('sine', 1320 * hi, 1320 * hi, 0.14, 0.07, 0.05); break;
      case 'invalid': tone('square', 150, 120, 0.15, 0.05); break;
      case 'hit': noise(0.35, 0.35, 900); tone('sine', 110, 50, 0.4, 0.35); break;
      case 'fade': tone('sine', 500, 200, 0.2, 0.04); break;
      case 'win': tone('sine', 523, 523, 0.18, 0.15); tone('sine', 659, 659, 0.18, 0.15, 0.15); tone('sine', 784, 784, 0.35, 0.15, 0.3); break;
      case 'lose': tone('sine', 392, 392, 0.2, 0.15); tone('sine', 330, 330, 0.2, 0.15, 0.18); tone('sine', 262, 262, 0.4, 0.15, 0.36); break;
    }
  };

  A.onEvent = function (e) {
    switch (e.type) {
      case 'bounce': case 'capture': case 'release': case 'spawn': case 'fade': case 'wall':
        A.play(e.type, e.owner); break;
      case 'hit': A.play('hit'); break;
      case 'place': A.play('place', e.owner); break;
    }
  };
})();
