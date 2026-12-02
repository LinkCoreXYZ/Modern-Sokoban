/* Storage: settings, statistics, progress and the autosaved game, kept on the device. */
(function (G) {
  'use strict';

  var PREFIX = 'modern-sokoban.v1.';

  var DEFAULTS = {
    settings: {
      mode: 'system',      // light | dark | system
      theme: 'ocean',      // ocean | sunset | forest
      sound: true,
      music: true,
      sfxVol: 0.8,
      musicVol: 0.5,
      vibration: true,
      dpad: false,
      unlockAll: false
    },
    stats: {
      started: 0,
      completed: 0,
      moves: 0,
      pushes: 0,
      undos: 0,
      seconds: 0
    },
    progress: {
      unlocked: 1,
      best: {}             // levelId -> { moves, pushes, seconds, stars }
    }
  };

  var mem = {};            // in-memory fallback when localStorage is unavailable
  var cache = {};
  var dirty = {};
  var flushTimer = null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function readRaw(key) {
    try {
      var raw = window.localStorage.getItem(PREFIX + key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    return key in mem ? clone(mem[key]) : null;
  }

  function writeRaw(key, value) {
    mem[key] = clone(value);
    try { window.localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  function removeRaw(key) {
    delete mem[key];
    try { window.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
  }

  function load(key) {
    var saved = readRaw(key);
    var base = clone(DEFAULTS[key]);
    if (saved && typeof saved === 'object') {
      for (var k in saved) { if (Object.prototype.hasOwnProperty.call(saved, k)) base[k] = saved[k]; }
    }
    return base;
  }

  function persist(key) {
    writeRaw(key, cache[key]);
    delete dirty[key];
  }

  function scheduleFlush(key) {
    dirty[key] = true;
    if (flushTimer) return;
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flush();
    }, 600);
  }

  function flush() {
    for (var key in dirty) { if (dirty[key]) persist(key); }
  }

  var Storage = {
    init: function () {
      cache.settings = load('settings');
      cache.stats = load('stats');
      cache.progress = load('progress');
      var save = readRaw('save');
      cache.save = save && typeof save === 'object' && typeof save.id === 'number' ? save : null;
    },

    flush: flush,

    /* ---- settings ---- */
    settings: function () { return cache.settings; },
    setSetting: function (key, value) {
      cache.settings[key] = value;
      persist('settings');
    },

    /* ---- statistics ---- */
    stats: function () { return cache.stats; },
    addStat: function (key, amount) {
      cache.stats[key] = (cache.stats[key] || 0) + (amount === undefined ? 1 : amount);
      scheduleFlush('stats');
    },

    /* ---- progress ---- */
    progress: function () { return cache.progress; },
    isUnlocked: function (id) {
      return cache.settings.unlockAll || id <= cache.progress.unlocked;
    },
    bestFor: function (id) { return cache.progress.best[id] || null; },
    totalStars: function () {
      var t = 0;
      for (var id in cache.progress.best) { t += cache.progress.best[id].stars || 0; }
      return t;
    },
    /* Records a finished level. Returns { newBest, firstTime }. */
    recordResult: function (id, res) {
      var prev = cache.progress.best[id];
      var firstTime = !prev;
      var newBest = firstTime || res.moves < prev.moves;
      if (newBest) {
        cache.progress.best[id] = {
          moves: res.moves,
          pushes: res.pushes,
          seconds: res.seconds,
          stars: Math.max(res.stars, prev ? prev.stars : 0)
        };
      } else if (res.stars > prev.stars) {
        prev.stars = res.stars;
      }
      if (id + 1 > cache.progress.unlocked) cache.progress.unlocked = id + 1;
      persist('progress');
      return { newBest: newBest, firstTime: firstTime };
    },

    /* ---- the autosaved game ---- */
    getSave: function () { return cache.save; },
    setSave: function (save) {
      cache.save = save;
      writeRaw('save', save);
    },
    clearSave: function () {
      cache.save = null;
      removeRaw('save');
    },

    /* ---- resets ---- */
    resetStats: function () {
      cache.stats = clone(DEFAULTS.stats);
      persist('stats');
    },
    resetAll: function () {
      cache.settings = clone(DEFAULTS.settings);
      cache.stats = clone(DEFAULTS.stats);
      cache.progress = clone(DEFAULTS.progress);
      persist('settings');
      persist('stats');
      persist('progress');
      Storage.clearSave();
    }
  };

  G.Storage = Storage;
})(window.SK = window.SK || {});
