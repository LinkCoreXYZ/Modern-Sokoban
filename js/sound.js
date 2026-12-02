/* Sound: synthesized effects and a soft procedural background track (Web Audio, no files needed). */
(function (G) {
  'use strict';

  var ctx = null;
  var master = null;
  var sfxBus = null;
  var musicBus = null;
  var noiseBuf = null;
  var musicTimer = null;
  var musicWanted = false;
  var nextBarTime = 0;
  var barIndex = 0;
  var stepFlip = false;

  var BPM = 76;
  var BEAT = 60 / BPM;
  var BAR = BEAT * 4;

  function hz(note) { return 440 * Math.pow(2, (note - 69) / 12); }

  /* Am - F - C - G, a calm loop. */
  var CHORDS = [
    { bass: 45, tones: [57, 60, 64, 69] },
    { bass: 41, tones: [53, 57, 60, 65] },
    { bass: 48, tones: [60, 64, 67, 72] },
    { bass: 43, tones: [55, 59, 62, 67] }
  ];

  function settings() { return G.Storage.settings(); }

  function ensure() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      master = ctx.createGain();
      master.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      var filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2400;
      filter.connect(master);
      musicBus = ctx.createGain();
      musicBus.connect(filter);
      applyVolumes(true);
    }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
    return ctx;
  }

  function applyVolumes(instant) {
    if (!ctx) return;
    var s = settings();
    var t = ctx.currentTime;
    var m = s.sound ? 1 : 0;
    var fx = s.sfxVol;
    var mu = s.music && s.sound ? s.musicVol * 0.5 : 0;
    if (instant) {
      master.gain.value = m;
      sfxBus.gain.value = fx;
      musicBus.gain.value = mu;
    } else {
      master.gain.setTargetAtTime(m, t, 0.03);
      sfxBus.gain.setTargetAtTime(fx, t, 0.03);
      musicBus.gain.setTargetAtTime(mu, t, 0.08);
    }
  }

  function tone(freq, start, dur, type, vol, dest, glideTo) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, start);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(dest || sfxBus);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  function noise(start, dur, vol, cutoff) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f);
    f.connect(g);
    g.connect(sfxBus);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  var SFX = {
    click: function (t) {
      tone(720, t, 0.07, 'sine', 0.28);
      tone(1080, t + 0.02, 0.06, 'sine', 0.12);
    },
    step: function (t) {
      stepFlip = !stepFlip;
      tone(stepFlip ? 210 : 185, t, 0.06, 'triangle', 0.14);
    },
    push: function (t) {
      noise(t, 0.14, 0.45, 520);
      tone(120, t, 0.16, 'sine', 0.5, null, 62);
    },
    goal: function (t) {
      noise(t, 0.08, 0.2, 500);
      tone(660, t, 0.18, 'triangle', 0.32);
      tone(990, t + 0.09, 0.26, 'triangle', 0.3);
    },
    leave: function (t) {
      tone(520, t, 0.12, 'triangle', 0.2, null, 380);
    },
    undo: function (t) {
      tone(540, t, 0.12, 'triangle', 0.24, null, 300);
    },
    bump: function (t) {
      tone(130, t, 0.07, 'square', 0.1, null, 90);
    },
    star: function (t, i) {
      var base = [72, 76, 79][i || 0] || 72;
      tone(hz(base), t, 0.4, 'triangle', 0.3);
      tone(hz(base + 12), t, 0.3, 'sine', 0.12);
    },
    win: function (t) {
      var notes = [60, 64, 67, 72, 76];
      for (var i = 0; i < notes.length; i++) {
        tone(hz(notes[i]), t + i * 0.1, 0.5, 'triangle', 0.3);
      }
      tone(hz(72), t + 0.55, 0.9, 'sine', 0.22);
      tone(hz(79), t + 0.55, 0.9, 'sine', 0.18);
    }
  };

  /* ---- background music ---- */
  function scheduleBar(t, chord, idx) {
    // soft pad
    for (var i = 0; i < 3; i++) {
      var f = hz(chord.tones[i]);
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      o.detune.value = (i - 1) * 4;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.9);
      g.gain.linearRampToValueAtTime(0.0001, t + BAR + 0.7);
      o.connect(g);
      g.connect(musicBus);
      o.start(t);
      o.stop(t + BAR + 0.8);
    }
    // bass
    tone(hz(chord.bass), t, BEAT * 3, 'triangle', 0.22, musicBus);
    // gentle plucked arpeggio
    var pattern = idx % 2 === 0 ? [0, 1, 2, 3, 2, 1, 2, 1] : [0, 2, 1, 3, 1, 2, 3, 2];
    for (var n = 0; n < 8; n++) {
      if (Math.random() < 0.22) continue;
      var note = chord.tones[pattern[n]] + 12;
      tone(hz(note), t + n * (BEAT / 2), 0.7, 'triangle', 0.1, musicBus);
    }
  }

  function musicTick() {
    if (!ctx || !musicWanted) return;
    while (nextBarTime < ctx.currentTime + 1.2) {
      scheduleBar(nextBarTime, CHORDS[barIndex % CHORDS.length], barIndex);
      nextBarTime += BAR;
      barIndex++;
    }
  }

  var Sound = {
    /* Call from a user gesture so browsers allow audio. */
    unlock: function () {
      ensure();
      if (settings().music && settings().sound) Sound.startMusic();
    },

    applyVolumes: function () {
      applyVolumes(false);
      var s = settings();
      if (s.music && s.sound) Sound.startMusic(); else Sound.stopMusic();
    },

    play: function (name, arg) {
      var s = settings();
      if (!s.sound || s.sfxVol <= 0) return;
      if (!ensure() || !SFX[name]) return;
      SFX[name](ctx.currentTime + 0.005, arg);
    },

    startMusic: function () {
      var s = settings();
      musicWanted = true;
      if (!s.music || !s.sound) return;
      if (!ensure()) return;
      applyVolumes(false);
      if (musicTimer) return;
      nextBarTime = ctx.currentTime + 0.15;
      musicTimer = setInterval(musicTick, 300);
      musicTick();
    },

    stopMusic: function () {
      musicWanted = false;
      if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
      if (ctx && musicBus) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    },

    /* Pause the audio engine while the page is hidden. */
    suspend: function () {
      if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (e) { /* ignore */ } }
    },
    resume: function () {
      if (ctx && ctx.state === 'suspended' && !document.hidden) { try { ctx.resume(); } catch (e) { /* ignore */ } }
    },

    vibrate: function (pattern) {
      if (!settings().vibration) return;
      try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignore */ }
    }
  };

  G.Sound = Sound;
})(window.SK = window.SK || {});
