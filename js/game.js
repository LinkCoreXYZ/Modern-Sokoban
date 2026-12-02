/* Game: one play session. Owns the engine state, timer, autosave and statistics. */
(function (G) {
  'use strict';

  var Eng = G.Engine;
  var Store = G.Storage;

  var state = null;
  var levelId = 0;
  var seconds = 0;
  var paused = false;
  var running = false;
  var timer = null;
  var listeners = {};

  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }
  function emit(ev, arg) {
    var list = listeners[ev] || [];
    for (var i = 0; i < list.length; i++) list[i](arg);
  }

  function levelById(id) { return G.LEVELS[id - 1] || null; }

  function save() {
    if (!state || !running) return;
    if (state.moves === 0) { Store.clearSave(); return; }
    Store.setSave({ id: levelId, h: state.history, s: seconds, t: Date.now() });
  }

  function startTimer() {
    stopTimer();
    timer = setInterval(function () {
      if (!running || paused || document.hidden) return;
      seconds++;
      Store.addStat('seconds', 1);
      if (seconds % 5 === 0) save();
      emit('tick', seconds);
    }, 1000);
  }

  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function begin(id, newState, secs) {
    levelId = id;
    state = newState;
    seconds = secs || 0;
    paused = false;
    running = true;
    startTimer();
    emit('start', state);
  }

  var Game = {
    on: on,
    level: levelById,

    get state() { return state; },
    get levelId() { return levelId; },
    get seconds() { return seconds; },
    get paused() { return paused; },
    get running() { return running; },

    /* A valid autosave, or null. */
    savedGame: function () {
      var sv = Store.getSave();
      if (!sv) return null;
      var lv = levelById(sv.id);
      if (!lv || typeof sv.h !== 'string' || !sv.h.length) return null;
      return sv;
    },

    start: function (id) {
      var lv = levelById(id);
      if (!lv) return false;
      Store.clearSave();
      Store.addStat('started', 1);
      begin(id, Eng.create(lv), 0);
      return true;
    },

    resumeSaved: function () {
      var sv = Game.savedGame();
      if (!sv) return false;
      var s = Eng.replay(levelById(sv.id), sv.h);
      if (!s) { Store.clearSave(); return false; }
      begin(sv.id, s, sv.s || 0);
      return true;
    },

    restart: function () {
      if (!levelById(levelId)) return;
      Store.clearSave();
      begin(levelId, Eng.create(levelById(levelId)), 0);
    },

    move: function (dir) {
      if (!running || paused || !state) return null;
      var r = Eng.move(state, dir);
      if (r.moved) {
        Store.addStat('moves', 1);
        if (r.pushed) Store.addStat('pushes', 1);
        save();
        emit('move', r);
        if (r.solved) finish();
      } else {
        emit('blocked', { dir: dir });
      }
      return r;
    },

    undo: function () {
      if (!running || paused || !state) return null;
      var r = Eng.undo(state);
      if (!r) return null;
      Store.addStat('undos', 1);
      save();
      emit('undo', r);
      return r;
    },

    pause: function () {
      if (!running || paused) return;
      paused = true;
      save();
      emit('pause');
    },

    unpause: function () {
      if (!running || !paused) return;
      paused = false;
      emit('unpause');
    },

    /* Leaves the game; progress stays autosaved so Continue works. */
    quit: function () {
      save();
      running = false;
      paused = false;
      stopTimer();
    },

    saveNow: save
  };

  function finish() {
    running = false;
    stopTimer();
    var lv = levelById(levelId);
    var st = Eng.stars(state.moves, lv.par);
    var rec = Store.recordResult(levelId, {
      moves: state.moves,
      pushes: state.pushes,
      seconds: seconds,
      stars: st
    });
    Store.addStat('completed', 1);
    Store.clearSave();
    emit('solved', {
      id: levelId,
      level: lv,
      moves: state.moves,
      pushes: state.pushes,
      seconds: seconds,
      stars: st,
      par: lv.par,
      newBest: rec.newBest,
      firstTime: rec.firstTime,
      hasNext: !!levelById(levelId + 1)
    });
  }

  G.Game = Game;
})(window.SK = window.SK || {});
