/* UI: screens, board rendering, input, settings and dialogs. */
(function (G) {
  'use strict';

  var Store = G.Storage;
  var Eng = G.Engine;
  var Game = G.Game;
  var Sound = G.Sound;

  var TIERS = ['Easy', 'Medium', 'Hard'];
  var PER_TIER = 8;
  var MOVE_GAP = 100;   // minimum ms between two moves (key repeat, swipes)

  var KEYMAP = {
    ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd',
    a: 'l', d: 'r', w: 'u', s: 'd'
  };

  var current = 'splash';
  var stack = [];
  var cell = 40;
  var tiles = [];
  var boxEls = [];
  var playerEl = null;
  var playerBody = null;
  var selectedTier = 'Easy';
  var selectedLevel = 1;
  var deferredInstall = null;
  var lastMoveAt = 0;
  var lastBumpAt = 0;
  var modalOpen = false;
  var toastTimer = null;
  var resultTimers = [];
  var splashDone = false;

  function $(id) { return document.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(s));
    var m = Math.floor(s / 60);
    var r = s % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2) + ':' + ('0' + r).slice(-2);
    return m + ':' + ('0' + r).slice(-2);
  }

  function fmtLong(s) {
    s = Math.floor(s);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (h > 0) return h + 'h ' + ('0' + m).slice(-2) + 'm';
    if (m > 0) return m + 'm ' + ('0' + (s % 60)).slice(-2) + 's';
    return s + 's';
  }

  function fmtNum(n) { return Number(n || 0).toLocaleString(); }

  /* ---------------- theme ---------------- */
  function applyTheme() {
    var s = Store.settings();
    var mode = s.mode;
    if (mode === 'system') {
      mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    var root = document.documentElement;
    root.setAttribute('data-mode', mode);
    root.setAttribute('data-theme', s.theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    var bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (meta && bg) meta.setAttribute('content', bg);
    if (current === 'newgame') updatePreview();
  }

  /* ---------------- navigation ---------------- */
  function show(name, opts) {
    var prev = document.querySelector('.screen.active');
    if (prev) prev.classList.remove('active', 'leaving-back');
    var el = $('screen-' + name);
    if (opts && opts.back) el.classList.add('leaving-back'); else el.classList.remove('leaving-back');
    el.scrollTop = 0;
    el.classList.add('active');
    current = name;
    onEnter(name);
  }

  function go(name) { stack.push(current); show(name); }

  function back() {
    if (!stack.length) return;
    show(stack.pop(), { back: true });
  }

  function root(name) { stack = []; show(name); }

  function onEnter(name) {
    if (name !== 'result') clearResultTimers();
    if (name === 'menu') refreshMenu();
    else if (name === 'newgame') enterNewGame();
    else if (name === 'stats') renderStats();
    else if (name === 'settings') syncSettings();
    else if (name === 'game') {
      layoutBoard();
      updateHud();
      $('pause-overlay').hidden = !Game.paused;
      if (Game.paused) updatePauseInfo();
    }
  }

  /* ---------------- dialogs ---------------- */
  function confirmDialog(title, text, okLabel) {
    return new Promise(function (resolve) {
      $('modal-title').textContent = title;
      $('modal-text').textContent = text;
      $('modal-ok').textContent = okLabel || 'OK';
      $('modal').hidden = false;
      modalOpen = true;
      $('modal-ok').focus();
      function close(v) {
        $('modal').hidden = true;
        modalOpen = false;
        $('modal-ok').onclick = null;
        $('modal-cancel').onclick = null;
        resolve(v);
      }
      $('modal-ok').onclick = function () { close(true); };
      $('modal-cancel').onclick = function () { close(false); };
    });
  }

  function toast(text, ms) {
    var t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 2400);
  }

  /* ---------------- menu ---------------- */
  function refreshMenu() {
    var sv = Game.savedGame();
    var btn = $('btn-continue');
    btn.hidden = !sv;
    if (sv) {
      var lv = Game.level(sv.id);
      $('continue-info').textContent = 'Level ' + sv.id + ' · ' + lv.tier + ' · ' + sv.h.length + ' moves';
    }
  }

  /* ---------------- new game ---------------- */
  function enterNewGame() {
    var next = Math.min(G.LEVELS.length, Store.progress().unlocked);
    if (!Store.isUnlocked(next)) next = 1;
    selectedLevel = next;
    selectedTier = G.LEVELS[next - 1].tier;
    renderLevelGrid();
  }

  function starsMarkup(n) {
    var out = '';
    for (var i = 0; i < 3; i++) {
      out += '<svg class="ico' + (i < n ? ' on' : '') + '"><use href="#i-star"/></svg>';
    }
    return out;
  }

  function renderLevelGrid() {
    qsa('#tier-tabs button').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.tier === selectedTier ? 'true' : 'false');
    });
    var grid = $('level-grid');
    grid.innerHTML = '';
    var start = TIERS.indexOf(selectedTier) * PER_TIER;
    for (var i = 0; i < PER_TIER; i++) {
      var id = start + i + 1;
      if (!G.LEVELS[id - 1]) continue;
      var locked = !Store.isUnlocked(id);
      var best = Store.bestFor(id);
      var b = document.createElement('button');
      b.className = 'lv' + (locked ? ' locked' : '') + (id === selectedLevel ? ' sel' : '');
      b.style.setProperty('--i', i);
      b.dataset.level = id;
      b.setAttribute('aria-label', 'Level ' + id + (locked ? ', locked' : ''));
      b.innerHTML = locked
        ? '<svg class="ico"><use href="#i-lock"/></svg>'
        : '<span>' + id + '</span><span class="mini-stars">' + starsMarkup(best ? best.stars : 0) + '</span>';
      grid.appendChild(b);
    }
    updatePreview();
  }

  function updatePreview() {
    var lv = G.LEVELS[selectedLevel - 1];
    if (!lv) return;
    $('preview-title').textContent = 'Level ' + selectedLevel;
    var s = Eng.create(lv);
    $('preview-meta').textContent = lv.tier + ' · ' + s.boxes.length + (s.boxes.length === 1 ? ' crate' : ' crates') + ' · Par ' + lv.par;
    var best = Store.bestFor(selectedLevel);
    $('preview-best').textContent = best ? 'Best: ' + best.moves + ' moves · ' + best.stars + ' ★' : 'Not played yet';
    $('start-label').textContent = 'Start Level ' + selectedLevel;
    drawPreview($('preview'), lv);
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.rect(x, y, w, h);
  }

  function drawPreview(canvas, level) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cssW = canvas.clientWidth || 150;
    var cssH = canvas.clientHeight || 106;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var s = Eng.create(level);
    var css = getComputedStyle(document.documentElement);
    function v(n) { return css.getPropertyValue(n).trim(); }
    var pad = 10 * dpr;
    var c = Math.floor(Math.min((canvas.width - pad * 2) / s.w, (canvas.height - pad * 2) / s.h));
    var ox = Math.round((canvas.width - c * s.w) / 2);
    var oy = Math.round((canvas.height - c * s.h) / 2);
    var x, y, p;
    for (y = 0; y < s.h; y++) {
      for (x = 0; x < s.w; x++) {
        p = y * s.w + x;
        var px = ox + x * c;
        var py = oy + y * c;
        if (s.cells[p] === 1) {
          ctx.fillStyle = v('--wall1');
          rr(ctx, px + 1, py + 1, c - 2, c - 2, c * 0.2);
          ctx.fill();
        } else if (s.cells[p] === 2) {
          ctx.fillStyle = (x + y) % 2 ? v('--floor2') : v('--floor1');
          ctx.fillRect(px, py, c, c);
          if (s.goal[p]) {
            ctx.strokeStyle = v('--goal');
            ctx.lineWidth = Math.max(2, c * 0.1);
            ctx.beginPath();
            ctx.arc(px + c / 2, py + c / 2, c * 0.2, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    }
    s.boxes.forEach(function (bp) {
      var bx = ox + (bp % s.w) * c;
      var by = oy + ((bp / s.w) | 0) * c;
      ctx.fillStyle = s.goal[bp] ? v('--boxdone1') : v('--box1');
      rr(ctx, bx + c * 0.12, by + c * 0.12, c * 0.76, c * 0.76, c * 0.16);
      ctx.fill();
    });
    ctx.fillStyle = v('--player1');
    ctx.beginPath();
    ctx.arc(ox + (s.player % s.w) * c + c / 2, oy + ((s.player / s.w) | 0) * c + c / 2, c * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ---------------- board ---------------- */
  function div(cls) {
    var d = document.createElement('div');
    d.className = cls;
    return d;
  }

  function buildBoard() {
    var s = Game.state;
    var board = $('board');
    board.innerHTML = '';
    tiles = [];
    boxEls = [];
    var x, y, p;
    for (y = 0; y < s.h; y++) {
      for (x = 0; x < s.w; x++) {
        p = y * s.w + x;
        var t = null;
        if (s.cells[p] === 1) {
          t = div('tile wall');
        } else if (s.cells[p] === 2) {
          t = div('tile floor' + ((x + y) % 2 ? ' alt' : ''));
          if (s.goal[p]) t.appendChild(div('goal-mark'));
        }
        if (t) {
          board.appendChild(t);
          tiles.push({ el: t, x: x, y: y });
        }
      }
    }
    for (var i = 0; i < s.boxes.length; i++) {
      var b = div('box');
      b.appendChild(div('box-body'));
      board.appendChild(b);
      boxEls.push(b);
    }
    playerEl = div('player face-d');
    playerBody = div('player-body');
    var eyes = div('eyes');
    eyes.appendChild(div('eye'));
    eyes.appendChild(div('eye'));
    playerBody.appendChild(eyes);
    playerEl.appendChild(playerBody);
    board.appendChild(playerEl);
    layoutBoard();
  }

  function place(el, pos, w) {
    el.style.transform = 'translate(' + (pos % w) * cell + 'px,' + Math.floor(pos / w) * cell + 'px)';
  }

  function layoutBoard() {
    var s = Game.state;
    if (!s || !playerEl) return;
    var wrap = $('board-wrap');
    var aw = wrap.clientWidth;
    var ah = wrap.clientHeight;
    if (aw < 10 || ah < 10) return;
    cell = Math.max(16, Math.floor(Math.min((aw - 6) / s.w, (ah - 6) / s.h, 76)));
    var board = $('board');
    board.style.width = cell * s.w + 'px';
    board.style.height = cell * s.h + 'px';
    board.style.setProperty('--cell', cell + 'px');
    tiles.forEach(function (t) {
      t.el.style.left = t.x * cell + 'px';
      t.el.style.top = t.y * cell + 'px';
      t.el.style.width = cell + 'px';
      t.el.style.height = cell + 'px';
    });
    // reposition without animating
    boxEls.concat([playerEl]).forEach(function (e) { e.style.transition = 'none'; });
    syncAll();
    void board.offsetWidth;
    boxEls.concat([playerEl]).forEach(function (e) { e.style.transition = ''; });
  }

  function syncAll() {
    var s = Game.state;
    if (!s || !playerEl) return;
    for (var i = 0; i < boxEls.length; i++) {
      var p = s.boxes[i];
      place(boxEls[i], p, s.w);
      boxEls[i].classList.toggle('on-goal', !!s.goal[p]);
      boxEls[i].classList.toggle('stuck', Eng.isStuck(s, i));
    }
    place(playerEl, s.player, s.w);
    playerEl.className = 'player face-' + s.facing;
  }

  function hop() {
    if (!playerBody) return;
    playerBody.classList.remove('hop');
    void playerBody.offsetWidth;
    playerBody.classList.add('hop');
  }

  function updateHud() {
    var s = Game.state;
    if (!s) return;
    var lv = s.level;
    $('hud-level').textContent = 'Level ' + lv.id;
    $('hud-sub').textContent = lv.tier + ' · Par ' + lv.par;
    $('hud-moves').textContent = s.moves;
    $('hud-pushes').textContent = s.pushes;
    $('hud-boxes').textContent = Eng.boxesPlaced(s) + '/' + s.boxes.length;
    $('hud-time').textContent = fmtTime(Game.seconds);
  }

  function updatePauseInfo() {
    var s = Game.state;
    if (!s) return;
    $('pause-info').textContent = 'Level ' + s.level.id + ' · ' + s.moves + ' moves · ' + fmtTime(Game.seconds);
  }

  function updateDpad() {
    $('dpad').hidden = !Store.settings().dpad;
    layoutBoard();
  }

  /* ---------------- game events ---------------- */
  function bindGame() {
    Game.on('start', function () {
      $('pause-overlay').hidden = true;
      buildBoard();
      updateHud();
    });

    Game.on('move', function (r) {
      var before = boxEls.map(function (e) { return e.classList.contains('on-goal'); });
      syncAll();
      hop();
      updateHud();
      if (r.pushed) {
        var el = boxEls[r.boxId];
        if (r.onGoal && !before[r.boxId]) {
          el.classList.remove('pop');
          void el.offsetWidth;
          el.classList.add('pop');
          Sound.play('goal');
          Sound.vibrate([14, 30, 14]);
        } else {
          Sound.play(r.wasOnGoal && !r.onGoal ? 'leave' : 'push');
          Sound.vibrate(10);
        }
      } else {
        Sound.play('step');
      }
    });

    Game.on('blocked', function () {
      syncAll();
      var now = performance.now();
      if (now - lastBumpAt > 220) {
        lastBumpAt = now;
        Sound.play('bump');
        var b = $('board');
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
      }
    });

    Game.on('undo', function () {
      syncAll();
      updateHud();
      Sound.play('undo');
    });

    Game.on('tick', function () {
      $('hud-time').textContent = fmtTime(Game.seconds);
    });

    Game.on('pause', function () {
      updatePauseInfo();
      $('pause-overlay').hidden = false;
      var first = $('pause-overlay').querySelector('.btn');
      if (first) first.focus();
    });

    Game.on('unpause', function () {
      $('pause-overlay').hidden = true;
    });

    Game.on('solved', function (res) {
      setTimeout(function () { showResult(res); }, 520);
    });
  }

  /* ---------------- result ---------------- */
  function clearResultTimers() {
    resultTimers.forEach(clearTimeout);
    resultTimers = [];
  }

  function showResult(r) {
    $('res-tier').textContent = r.level.tier + ' · Level ' + r.id;
    $('res-title').textContent = r.stars === 3 ? 'Perfect!' : 'Level Complete!';
    $('res-moves').textContent = r.moves;
    $('res-par').textContent = 'Par ' + r.par;
    $('res-pushes').textContent = r.pushes;
    $('res-time').textContent = fmtTime(r.seconds);
    $('res-badge').hidden = !r.newBest;
    $('btn-next').hidden = !r.hasNext;
    $('res-note').textContent = r.hasNext ? '' : 'You have cleared every level. Great work!';
    var stars = qsa('#res-stars .star');
    stars.forEach(function (s) { s.classList.remove('on'); });
    stack = ['menu'];
    show('result');
    Sound.play('win');
    Sound.vibrate([30, 40, 30, 40, 60]);
    for (var i = 0; i < r.stars; i++) {
      (function (i) {
        resultTimers.push(setTimeout(function () {
          stars[i].classList.add('on');
          Sound.play('star', i);
        }, 450 + i * 380));
      })(i);
    }
  }

  /* ---------------- starting games ---------------- */
  function startLevel(id) {
    if (!Game.start(id)) return;
    stack = ['menu'];
    show('game');
    updateDpad();
  }

  function startFromSetup() {
    var sv = Game.savedGame();
    if (sv) {
      confirmDialog('Start a new game?', 'Your saved game will be replaced.', 'Start').then(function (ok) {
        if (ok) startLevel(selectedLevel);
      });
    } else {
      startLevel(selectedLevel);
    }
  }

  function continueGame() {
    if (Game.resumeSaved()) {
      stack = ['menu'];
      show('game');
      updateDpad();
    } else {
      toast('That saved game could not be loaded.');
      refreshMenu();
    }
  }

  function askRestart() {
    if (!Game.running) return;
    var wasPaused = Game.paused;
    if (!wasPaused) Game.pause();
    confirmDialog('Restart level?', 'Your progress on this level will be lost.', 'Restart').then(function (ok) {
      if (ok) {
        Game.restart();
      } else if (!wasPaused) {
        Game.unpause();
      }
    });
  }

  /* ---------------- input ---------------- */
  function tryMove(dir) {
    var now = performance.now();
    if (now - lastMoveAt < MOVE_GAP) return false;
    if (!Game.running || Game.paused) return false;
    lastMoveAt = now;
    Game.move(dir);
    return true;
  }

  function bindInput() {
    document.addEventListener('keydown', function (e) {
      if (modalOpen) {
        if (e.key === 'Escape') $('modal-cancel').click();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (current === 'splash') { finishSplash(); return; }
      var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      if (current === 'game') {
        if (Game.paused) {
          if (key === 'Escape' || key === 'p') { e.preventDefault(); Game.unpause(); }
          return;
        }
        var dir = KEYMAP[key];
        if (dir) { e.preventDefault(); tryMove(dir); return; }
        if (key === 'z' || key === 'u' || key === 'Backspace') { e.preventDefault(); Game.undo(); }
        else if (key === 'r') { askRestart(); }
        else if (key === 'Escape' || key === 'p') { e.preventDefault(); Game.pause(); }
        return;
      }
      if ((key === 'Escape' || key === 'Backspace') && stack.length && current !== 'result') {
        e.preventDefault();
        back();
      }
    });

    // swipe / drag on the board area
    var wrap = $('board-wrap');
    var sw = null;
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sw = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!sw || e.pointerId !== sw.id) return;
      var dx = e.clientX - sw.x;
      var dy = e.clientY - sw.y;
      var th = Math.max(18, cell * 0.55);
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      var dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u');
      if (tryMove(dir)) { sw.x = e.clientX; sw.y = e.clientY; }
    });
    function endSwipe() { sw = null; }
    wrap.addEventListener('pointerup', endSwipe);
    wrap.addEventListener('pointercancel', endSwipe);

    // on-screen D-pad with press-and-hold repeat
    var holdTimer = null;
    var repeatTimer = null;
    function stopHold() {
      clearTimeout(holdTimer);
      clearInterval(repeatTimer);
      holdTimer = repeatTimer = null;
    }
    qsa('.dp').forEach(function (btn) {
      btn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        var dir = btn.dataset.dir;
        stopHold();
        tryMove(dir);
        holdTimer = setTimeout(function () {
          repeatTimer = setInterval(function () { tryMove(dir); }, 130);
        }, 280);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
        btn.addEventListener(ev, stopHold);
      });
    });

    // app-wide clicks
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      if (!btn.classList.contains('dp') && btn.dataset.action !== 'undo') Sound.play('click');

      if (btn.classList.contains('lv')) { pickLevel(parseInt(btn.dataset.level, 10)); return; }
      if (btn.dataset.tier) { pickTier(btn.dataset.tier); return; }
      var seg = btn.closest('[data-seg]');
      if (seg) { setChoice(seg.dataset.seg, btn.dataset.value); return; }
      if (btn.dataset.action) handleAction(btn.dataset.action);
    });
  }

  function pickTier(tier) {
    selectedTier = tier;
    var start = TIERS.indexOf(tier) * PER_TIER;
    var pick = start + 1;
    for (var i = 0; i < PER_TIER; i++) {
      var id = start + i + 1;
      if (Store.isUnlocked(id) && !Store.bestFor(id)) { pick = id; break; }
      if (Store.isUnlocked(id)) pick = id;
    }
    selectedLevel = pick;
    renderLevelGrid();
  }

  function pickLevel(id) {
    if (!Store.isUnlocked(id)) {
      toast('Finish level ' + (id - 1) + ' to unlock this one.');
      return;
    }
    selectedLevel = id;
    renderLevelGrid();
  }

  function handleAction(action) {
    switch (action) {
      case 'continue': continueGame(); break;
      case 'play': go('newgame'); break;
      case 'howto': go('howto'); break;
      case 'stats': go('stats'); break;
      case 'settings': go('settings'); break;
      case 'about': go('about'); break;
      case 'back': back(); break;
      case 'start': startFromSetup(); break;
      case 'pause': Game.pause(); break;
      case 'resume': Game.unpause(); break;
      case 'restart-ask': askRestart(); break;
      case 'undo': Game.undo(); break;
      case 'pause-settings': go('settings'); break;
      case 'quit':
        Game.quit();
        root('menu');
        toast('Game saved. Tap Continue to resume.');
        break;
      case 'next': startLevel(Game.levelId + 1); break;
      case 'again': startLevel(Game.levelId); break;
      case 'menu': root('menu'); break;
      case 'install': doInstall(); break;
      case 'reset-stats':
        confirmDialog('Reset statistics?', 'Your level progress and stars are kept.', 'Reset').then(function (ok) {
          if (ok) { Store.resetStats(); renderStats(); toast('Statistics reset.'); }
        });
        break;
      case 'reset-all':
        confirmDialog('Erase all data?', 'This removes settings, statistics, progress and your saved game.', 'Erase').then(function (ok) {
          if (!ok) return;
          Game.quit();
          Store.resetAll();
          applyTheme();
          Sound.applyVolumes();
          root('menu');
          toast('All data erased.');
        });
        break;
    }
  }

  /* ---------------- statistics ---------------- */
  function renderStats() {
    var st = Store.stats();
    var solved = Object.keys(Store.progress().best).length;
    var items = [
      ['Levels solved', solved + ' / ' + G.LEVELS.length],
      ['Stars earned', Store.totalStars() + ' / ' + G.LEVELS.length * 3],
      ['Games started', fmtNum(st.started)],
      ['Games won', fmtNum(st.completed)],
      ['Total moves', fmtNum(st.moves)],
      ['Total pushes', fmtNum(st.pushes)],
      ['Undos used', fmtNum(st.undos)],
      ['Time played', fmtLong(st.seconds)]
    ];
    var grid = $('stats-grid');
    grid.innerHTML = '';
    items.forEach(function (it, i) {
      var d = div('stat');
      d.style.setProperty('--i', i);
      d.innerHTML = '<small></small><b></b>';
      d.firstChild.textContent = it[0];
      d.lastChild.textContent = it[1];
      grid.appendChild(d);
    });
  }

  /* ---------------- settings ---------------- */
  function syncSettings() {
    var s = Store.settings();
    qsa('[data-setting]').forEach(function (inp) {
      var v = s[inp.dataset.setting];
      if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v;
    });
    qsa('[data-seg]').forEach(function (g) {
      var cur = s[g.dataset.seg];
      qsa('button', g).forEach(function (b) {
        b.setAttribute('aria-pressed', b.dataset.value === cur ? 'true' : 'false');
      });
    });
  }

  function setChoice(key, value) {
    Store.setSetting(key, value);
    applyTheme();
    syncSettings();
  }

  function bindSettings() {
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t.dataset || !t.dataset.setting) return;
      var key = t.dataset.setting;
      var val = t.type === 'checkbox' ? t.checked : parseFloat(t.value);
      Store.setSetting(key, val);
      applySetting(key);
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t.dataset || !t.dataset.setting) return;
      if (t.type === 'checkbox') Sound.play('click');
      else if (t.dataset.setting === 'sfxVol') Sound.play('goal');
      if (t.dataset.setting === 'vibration' && t.checked) Sound.vibrate(30);
    });
  }

  function applySetting(key) {
    if (key === 'sound' || key === 'music' || key === 'musicVol' || key === 'sfxVol') {
      Sound.unlock();
      Sound.applyVolumes();
    } else if (key === 'dpad') {
      updateDpad();
    }
  }

  /* ---------------- install (PWA) ---------------- */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }

  /* True when the game runs inside another page (for example WebOS), where installing makes no sense. */
  function isEmbedded() {
    try { return window.self !== window.top; } catch (e) { return true; }
  }

  /* The Install button stays hidden unless the browser says the game can really be installed. */
  function bindInstall() {
    var btn = $('btn-install');
    btn.hidden = true;
    if (isStandalone() || isEmbedded()) return;
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstall = e;
      btn.hidden = false;
    });
    window.addEventListener('appinstalled', function () {
      deferredInstall = null;
      btn.hidden = true;
      toast('Installed. Enjoy!');
    });
  }

  function doInstall() {
    if (!deferredInstall) { $('btn-install').hidden = true; return; }
    var p = deferredInstall;
    deferredInstall = null;
    $('btn-install').hidden = true;
    p.prompt();
  }

  /* ---------------- splash / lifecycle ---------------- */
  function finishSplash() {
    if (splashDone) return;
    splashDone = true;
    root('menu');
  }

  function init() {
    applyTheme();
    bindGame();
    bindInput();
    bindSettings();
    bindInstall();
    syncSettings();

    $('screen-splash').addEventListener('click', finishSplash);
    setTimeout(finishSplash, 2300);

    // browsers only allow audio after a gesture
    var unlocked = false;
    function unlockAudio() {
      if (unlocked) return;
      unlocked = true;
      Sound.unlock();
    }
    document.addEventListener('pointerdown', unlockAudio, true);
    document.addEventListener('keydown', unlockAudio, true);

    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: light)');
      var onChange = function () { if (Store.settings().mode === 'system') applyTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }

    window.addEventListener('resize', function () {
      if (current === 'game') layoutBoard();
      else if (current === 'newgame') updatePreview();
    });
    if (window.ResizeObserver) {
      new ResizeObserver(function () { if (current === 'game') layoutBoard(); }).observe($('board-wrap'));
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (Game.running && !Game.paused && current === 'game') Game.pause();
        Game.saveNow();
        Store.flush();
        Sound.suspend();
      } else {
        Sound.resume();
      }
    });
    window.addEventListener('pagehide', function () { Game.saveNow(); Store.flush(); });

    // first-time default: show the D-pad on small touch screens only if the person asks
    document.addEventListener('contextmenu', function (e) { if (current === 'game') e.preventDefault(); });
  }

  G.UI = { init: init, toast: toast };
})(window.SK = window.SK || {});
