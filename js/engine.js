/* Engine: the pure Sokoban rules. No DOM, no storage. */
(function (G) {
  'use strict';

  var DIRS = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] };

  /* Builds a fresh game state from a level definition.
     cells: 0 void, 1 wall, 2 floor. History uses l/r/u/d for steps and L/R/U/D for pushes. */
  function create(level) {
    var rows = level.rows;
    var h = rows.length;
    var w = 0;
    var i;
    for (i = 0; i < h; i++) { if (rows[i].length > w) w = rows[i].length; }

    var cells = new Uint8Array(w * h);
    var goal = new Uint8Array(w * h);
    var boxAt = new Int16Array(w * h);
    var boxes = [];
    var player = -1;
    var x, y;

    for (i = 0; i < boxAt.length; i++) boxAt[i] = -1;

    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var ch = rows[y].charAt(x) || '-';
        var p = y * w + x;
        switch (ch) {
          case '#': cells[p] = 1; break;
          case ' ': cells[p] = 2; break;
          case '.': cells[p] = 2; goal[p] = 1; break;
          case '$': cells[p] = 2; boxes.push(p); break;
          case '*': cells[p] = 2; goal[p] = 1; boxes.push(p); break;
          case '@': cells[p] = 2; player = p; break;
          case '+': cells[p] = 2; goal[p] = 1; player = p; break;
          default: cells[p] = 0;
        }
      }
    }
    for (i = 0; i < boxes.length; i++) boxAt[boxes[i]] = i;

    return {
      level: level,
      w: w,
      h: h,
      cells: cells,
      goal: goal,
      boxes: boxes,
      boxAt: boxAt,
      player: player,
      facing: 'd',
      moves: 0,
      pushes: 0,
      history: ''
    };
  }

  function isSolved(s) {
    for (var i = 0; i < s.boxes.length; i++) {
      if (!s.goal[s.boxes[i]]) return false;
    }
    return true;
  }

  function boxesPlaced(s) {
    var n = 0;
    for (var i = 0; i < s.boxes.length; i++) { if (s.goal[s.boxes[i]]) n++; }
    return n;
  }

  /* Tries to move the player one step. Returns a result object. */
  function move(s, dir) {
    var d = DIRS[dir];
    if (!d) return { moved: false };
    s.facing = dir;
    var px = s.player % s.w;
    var py = (s.player / s.w) | 0;
    var nx = px + d[0];
    var ny = py + d[1];
    if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) return { moved: false, blocked: true };
    var np = ny * s.w + nx;
    if (s.cells[np] !== 2) return { moved: false, blocked: true };

    var bid = s.boxAt[np];
    if (bid >= 0) {
      var bx = nx + d[0];
      var by = ny + d[1];
      if (bx < 0 || by < 0 || bx >= s.w || by >= s.h) return { moved: false, blocked: true };
      var bp = by * s.w + bx;
      if (s.cells[bp] !== 2 || s.boxAt[bp] >= 0) return { moved: false, blocked: true };
      s.boxAt[np] = -1;
      s.boxAt[bp] = bid;
      s.boxes[bid] = bp;
      s.player = np;
      s.moves++;
      s.pushes++;
      s.history += dir.toUpperCase();
      return {
        moved: true,
        pushed: true,
        boxId: bid,
        from: np,
        to: bp,
        wasOnGoal: !!s.goal[np],
        onGoal: !!s.goal[bp],
        solved: isSolved(s)
      };
    }

    s.player = np;
    s.moves++;
    s.history += dir;
    return { moved: true, pushed: false, solved: false };
  }

  /* Takes back the last step (and the push, if there was one). */
  function undo(s) {
    if (!s.history.length) return null;
    var ch = s.history.charAt(s.history.length - 1);
    s.history = s.history.slice(0, -1);
    var pushed = ch !== ch.toLowerCase();
    var dir = ch.toLowerCase();
    var d = DIRS[dir];
    var delta = d[1] * s.w + d[0];
    var res = { dir: dir, pushed: pushed };
    var here = s.player;

    if (pushed) {
      var ahead = here + delta;
      var bid = s.boxAt[ahead];
      s.boxAt[ahead] = -1;
      s.boxAt[here] = bid;
      s.boxes[bid] = here;
      s.pushes--;
      res.boxId = bid;
      res.to = here;
      res.onGoal = !!s.goal[here];
      res.wasOnGoal = !!s.goal[ahead];
    }
    s.player = here - delta;
    s.moves--;
    s.facing = dir;
    return res;
  }

  /* A box is stuck for good when it sits in a corner and is not on a goal. */
  function isStuck(s, id) {
    var p = s.boxes[id];
    if (s.goal[p]) return false;
    var w = s.w;
    var x = p % w;
    var y = (p / w) | 0;
    function blocked(cx, cy) {
      if (cx < 0 || cy < 0 || cx >= s.w || cy >= s.h) return true;
      return s.cells[cy * w + cx] !== 2;
    }
    var horiz = blocked(x - 1, y) || blocked(x + 1, y);
    var vert = blocked(x, y - 1) || blocked(x, y + 1);
    return horiz && vert;
  }

  /* Rebuilds a state by replaying a history string. Returns null if it does not fit the level. */
  function replay(level, history) {
    var s = create(level);
    for (var i = 0; i < history.length; i++) {
      var r = move(s, history.charAt(i).toLowerCase());
      if (!r.moved) return null;
    }
    return s;
  }

  function stars(moves, par) {
    if (moves <= Math.ceil(par * 1.3)) return 3;
    if (moves <= par * 2) return 2;
    return 1;
  }

  G.Engine = {
    DIRS: DIRS,
    create: create,
    move: move,
    undo: undo,
    isSolved: isSolved,
    isStuck: isStuck,
    boxesPlaced: boxesPlaced,
    replay: replay,
    stars: stars
  };
})(window.SK = window.SK || {});
