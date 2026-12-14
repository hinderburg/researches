// Rule tests + bot-vs-bot autoplay. Runs without requestAnimationFrame (works in a hidden tab).
(function () {
  'use strict';
  var MP = window.MP, C = MP.CFG, G = MP.G, Sim = MP.Sim, Shape = MP.Shape;
  var A = C.arena;

  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
  function near(a, b, eps, msg) { assert(Math.abs(a - b) <= (eps || 1e-6), (msg || 'near') + ': ' + a + ' vs ' + b); }
  function run(s, sec) { var n = Math.round(sec / C.dt); for (var i = 0; i < n; i++) Sim.step(s, C.dt); }
  function sandbox() { return Sim.create({ mode: 'sandbox', seed: 1, noGenerator: true }); }
  function duel(circles) { return Sim.create({ mode: 'duel', circles: !!circles, seed: 1, noGenerator: true }); }
  function orb(s, x, y, vx, vy) { var o = Sim.spawnOrb(s, x, y, 0, 1); o.vx = vx; o.vy = vy; return o; }
  function line(s, owner, pts) { var sh = { type: 'line', pts: pts, len: G.polyLen(pts) }; return Sim.addConstruct(s, owner, sh); }
  function has(s, type) { return s.events.some(function (e) { return e.type === type; }); }

  var T = [];
  function test(name, fn) { T.push({ name: name, fn: fn }); }

  test('line: a horizontal mirror flips vy, keeps speed, recolours, costs charge', function () {
    var s = sandbox(), o = orb(s, 4.5, 3, 0, 4);
    line(s, 0, [{ x: 3, y: 5 }, { x: 6, y: 5 }]);
    run(s, 1);
    assert(has(s, 'bounce'), 'no bounce');
    assert(o.vy < 0, 'vy not flipped');
    near(o.vx, 0, 1e-9, 'vx'); near(Math.hypot(o.vx, o.vy), 4, 1e-9, 'speed');
    near(o.charge, 1 - C.orb.lossLine, 1e-9, 'charge');
    assert(o.owner === 0, 'owner');
  });

  test('line: a 45° mirror turns +y into +x', function () {
    var s = sandbox(), o = orb(s, 4.5, 2, 0, 4);
    line(s, 0, [{ x: 3, y: 4 }, { x: 6, y: 7 }]);
    run(s, 1.2);
    near(o.vx, 4, 1e-9, 'vx'); near(o.vy, 0, 1e-9, 'vy');
  });

  test('line: a fast orb cannot tunnel through (substeps)', function () {
    var s = sandbox(), o = orb(s, 4.5, 3, 0, 60);
    line(s, 0, [{ x: 3, y: 5 }, { x: 6, y: 5 }]);
    run(s, 0.1);
    assert(o.y < 5, 'tunnelled: y=' + o.y);
  });

  test('wall: bounce keeps speed and costs lossWall', function () {
    var s = sandbox(), o = orb(s, 0.6, 8, -4, 0);
    run(s, 0.3);
    assert(o.vx > 0, 'no wall bounce');
    near(Math.hypot(o.vx, o.vy), 4, 1e-9, 'speed');
    near(o.charge, 1 - C.orb.lossWall, 1e-9, 'charge');
  });

  test('circle: captures, holds 2.5 s, fires along the exit with full charge, single use', function () {
    var s = sandbox(), o = orb(s, 4.5, 1.5, 0, 4);
    o.charge = 0.5;
    var c = Sim.addConstruct(s, 0, { type: 'circle', x: 4.5, y: 4, r: 1, ex: 1, ey: 0 });
    run(s, 0.6);                                   // enters the ring at y = 3, t = 0.375 s
    assert(o.held === c.id && c.holding === o.id, 'not captured');
    run(s, C.circle.hold - 0.4);                   // held for 2.325 s
    assert(o.held === c.id, 'released too early');
    run(s, 0.3);                                   // 2.625 s > hold
    assert(!o.held, 'not released');
    near(o.vx, C.orb.speed, 1e-9, 'vx'); near(o.vy, 0, 1e-9, 'vy');
    near(o.charge, 1, 1e-9, 'charge');
    assert(c.used && c.dying, 'circle not consumed');
    run(s, 0.5);
    assert(s.constructs.indexOf(c) < 0, 'circle not removed');
  });

  test('crystal: any colour deals 1 damage; own goals and neutral hits are counted', function () {
    var s = duel(), a = orb(s, 4.5, 4, 0, -4), b = orb(s, 4.5, 12, 0, 4);
    a.owner = 0;
    run(s, 1);
    assert(s.players[0].hp === C.match.crystalHp - 1, 'blue hp ' + s.players[0].hp);
    assert(s.players[1].hp === C.match.crystalHp - 1, 'red hp ' + s.players[1].hp);
    assert(s.players[0].stats.ownGoals === 1, 'own goal');
    assert(s.players[1].stats.neutralTaken === 1, 'neutral');
    assert(s.orbs.length === 0, 'orbs not removed');
  });

  test('mana: an invalid shape costs nothing, a valid one costs ceil(len/2)', function () {
    var s = duel();
    s.players[0].mana = 5;
    orb(s, 4.5, 4, 1, 0);
    var r1 = Sim.place(s, 0, Shape.line([{ x: 3, y: 4 }, { x: 6, y: 4 }]));
    assert(!r1.ok && r1.reason === 'orb', 'overlap accepted: ' + r1.reason);
    near(s.players[0].mana, 5, 1e-9, 'mana after invalid');
    assert(s.players[0].stats.invalid === 1, 'invalid not counted');
    var r2 = Sim.place(s, 0, Shape.line([{ x: 2, y: 6 }, { x: 6, y: 6 }]));
    assert(r2.ok, 'valid refused: ' + r2.reason);
    near(s.players[0].mana, 3, 1e-9, 'mana after valid');
    var r3 = Sim.place(s, 0, Shape.line([{ x: 0.5, y: 2.6 }, { x: 8.4, y: 2.6 }]));
    assert(!r3.ok && r3.reason === 'mana', 'expected mana refusal, got ' + r3.reason);
    assert(s.players[0].stats.rejected === 1, 'refusal not counted');
  });

  test('limits: three constructs per mage; your half only', function () {
    var s = duel();
    s.players[0].mana = 10;
    for (var i = 0; i < 3; i++) assert(Sim.place(s, 0, Shape.line([{ x: 1 + i * 2.5, y: 5 }, { x: 2.5 + i * 2.5, y: 5 }])).ok, 'place ' + i);
    var r = Sim.place(s, 0, Shape.line([{ x: 2, y: 3.5 }, { x: 4, y: 3.5 }]));
    assert(!r.ok && r.reason === 'slots' && r.freeIn > 7, 'slot limit: ' + r.reason);
    var s2 = duel();
    var z = Sim.place(s2, 0, Shape.line([{ x: 2, y: 12 }, { x: 4, y: 12 }]));
    assert(!z.ok && z.reason === 'zone', 'enemy half accepted');
  });

  test('preview equals the real simulation (same step, same dt)', function () {
    var s = Sim.create({ mode: 'duel', circles: true, seed: 3 });
    orb(s, 2, 4, 2.2, 3.3); orb(s, 7, 3, -3.1, 2.5); orb(s, 4.5, 11, 0.7, -3.9);
    line(s, 0, [{ x: 1, y: 6.5 }, { x: 3.5, y: 5.8 }, { x: 5, y: 6.4 }]);
    line(s, 1, [{ x: 3, y: 10 }, { x: 7, y: 10.8 }]);
    Sim.addConstruct(s, 0, { type: 'circle', x: 6.5, y: 5, r: 1, ex: -0.6, ey: 0.8 });
    var pred = Sim.predict(s, 3), ids = s.orbs.map(function (o) { return o.id; });
    run(s, 3);
    var events = 0;
    ids.forEach(function (id) {
      var path = pred.paths[id], o = Sim.orbById(s, id), last = path[path.length - 1];
      if (!o) { assert(last.t < 3 - 1e-6, 'orb ' + id + ' alive in preview, gone in sim'); return; }
      assert(Math.abs(last.t - 3) < 1e-6, 'orb ' + id + ' gone in preview, alive in sim');
      near(o.x, last.x, 1e-9, 'x of ' + id); near(o.y, last.y, 1e-9, 'y of ' + id);
    });
    pred.events.forEach(function (e) { if (e.type !== 'spawn') events++; });
    assert(events > 2, 'scenario had no interactions');
  });

  test('symmetry: a point-mirrored scenario gives the point-mirrored result', function () {
    var a = duel(), b = duel();
    var oa = orb(a, 2, 5, 1.7, 3.6), ob = orb(b, A.w - 2, A.l - 5, -1.7, -3.6);
    line(a, 0, [{ x: 1, y: 6.5 }, { x: 5, y: 6 }]);
    line(b, 1, [{ x: A.w - 1, y: A.l - 6.5 }, { x: A.w - 5, y: A.l - 6 }]);
    for (var i = 0; i < 400; i++) { Sim.step(a, C.dt); Sim.step(b, C.dt); }
    near(oa.x, A.w - ob.x, 1e-6, 'x'); near(oa.y, A.l - ob.y, 1e-6, 'y'); near(oa.charge, ob.charge, 1e-9, 'charge');
    assert(oa.owner === 0 && ob.owner === 1, 'owners');
  });

  test('generator: emissions alternate sides and pairs are point-symmetric', function () {
    var s = Sim.create({ mode: 'duel', seed: 5, firstSide: 0 }), dirs = [];
    for (var k = 0; k < 6; k++) { dirs.push({ toward: s.gen.toward, dx: s.gen.dx, dy: s.gen.dy }); s.gen.k++; Sim.planEmission(s); }
    for (k = 0; k < 6; k += 2) {
      assert(dirs[k].toward === 0 && dirs[k + 1].toward === 1, 'alternation');
      near(dirs[k].dx, -dirs[k + 1].dx, 1e-12, 'dx'); near(dirs[k].dy, -dirs[k + 1].dy, 1e-12, 'dy');
      assert(dirs[k].dy < 0, 'toward blue goes -y');
    }
  });

  test('charge: an orb trapped between mirrors fades out before its lifetime', function () {
    var s = sandbox(), o = orb(s, 4.5, 4.5, 0, 4), faded = null;
    line(s, 0, [{ x: 3, y: 3 }, { x: 6, y: 3 }]); line(s, 0, [{ x: 3, y: 6 }, { x: 6, y: 6 }]);
    for (var i = 0; i < 14 / C.dt && !faded; i++) { Sim.step(s, C.dt); s.events.forEach(function (e) { if (e.type === 'fade') faded = e; }); }
    assert(faded && faded.t < C.orb.life - 1, 'did not dissipate early: ' + (faded && faded.t));
  });

  test('match: time out with equal HP is a draw, otherwise more HP wins', function () {
    var s = duel(); s.t = C.match.duration - 0.001; Sim.step(s, C.dt);
    assert(s.over && s.winner === -1 && s.endReason === 'timer', 'draw');
    var s2 = duel(); s2.players[1].hp = 2; s2.t = C.match.duration - 0.001; Sim.step(s2, C.dt);
    assert(s2.winner === 0, 'hp winner');
    var s3 = duel(); s3.players[0].hp = 1; orb(s3, 4.5, 4, 0, -4); run(s3, 1);
    assert(s3.over && s3.winner === 1 && s3.endReason === 'crystal', 'crystal break');
  });

  test('classify: blocking a shot on your crystal is defence; opening one on theirs is attack', function () {
    var s = duel();
    s.players[0].mana = 10;
    orb(s, 4.5, 6.5, 0, -4);
    var r = Sim.place(s, 0, Shape.line([{ x: 3, y: 4.5 }, { x: 6, y: 4.0 }]));
    assert(r.ok && r.kind === 'defense', 'kind ' + r.kind + ' ' + r.reason);
    var s2 = duel();
    s2.players[0].mana = 10;
    orb(s2, 1.5, 2.5, 0, 4);
    var aim = G.norm(A.w / 2 - 1.5, A.l - C.crystal.inset - 5.5), din = { x: 0, y: 1 };
    var sh = MP.Bot.mirrorLine(s2, 0, { x: 1.5, y: 5.5 }, din, aim, 0.9);
    var r2 = Sim.place(s2, 0, sh);
    assert(r2.ok && r2.kind === 'attack', 'kind ' + r2.kind + ' ' + r2.reason);
  });

  test('shape: a straight stroke is one segment; a zigzag keeps at most 4', function () {
    var raw = [];
    for (var i = 0; i <= 30; i++) raw.push({ x: 2 + i * 0.1, y: 4 + Math.sin(i) * 0.02 });
    var l = Shape.line(raw);
    assert(l.type === 'line' && l.pts.length === 2, 'segments: ' + (l.pts && l.pts.length));
    near(l.len, 3, 0.05, 'len');
    var zz = [];
    for (i = 0; i <= 80; i++) zz.push({ x: 1 + i * 0.09, y: 4 + ((i % 10) < 5 ? (i % 10) : 10 - (i % 10)) * 0.25 });
    var z2 = Shape.line(zz);
    assert(z2.type === 'line' && z2.pts.length - 1 <= C.line.maxSegs, 'too many segments: ' + (z2.pts.length - 1));
  });

  test('shape: a loop becomes a circle (auto); a tail aims the exit; a U-turn stays a line', function () {
    var s = duel(true), raw = [], i;
    for (i = 0; i <= 40; i++) { var a = -Math.PI / 2 + i / 40 * Math.PI * 2; raw.push({ x: 4.5 + Math.cos(a) * 1.1, y: 4 + Math.sin(a) * 1.1 }); }
    var c = Shape.resolve(s, 0, raw, 'auto');
    assert(c.type === 'circle', 'loop not a circle: ' + c.type);
    near(c.x, 4.5, 0.15, 'cx'); near(c.y, 4, 0.15, 'cy'); near(c.r, 1.1, 0.12, 'r');
    assert(!c.aimed, 'loop without a tail should use the default exit');
    var tail = raw.concat([{ x: 5.2, y: 2.9 }, { x: 6.0, y: 2.9 }, { x: 6.8, y: 2.9 }]);
    var c2 = Shape.resolve(s, 0, tail, 'auto');
    assert(c2.type === 'circle' && c2.aimed && c2.ex > 0.7, 'tail did not aim: ' + JSON.stringify(c2));
    var u = [];
    for (i = 0; i <= 20; i++) u.push({ x: 2 + i * 0.15, y: 4 });
    for (i = 0; i <= 20; i++) u.push({ x: 5 - i * 0.15, y: 4.15 });
    assert(Shape.resolve(s, 0, u, 'auto').type === 'line', 'U-turn became a circle');
    var p1 = duel(false);
    assert(Shape.resolve(p1, 0, raw, 'auto').type === 'line', 'P1 must not make circles');
  });

  test('camera: unproject(project(p)) = p for every preset; the arena fits the screen', function () {
    var cv = document.createElement('canvas'), v = new MP.View(cv);
    v.resize(360, 800, 1, 58, 130);
    Object.keys(MP.CAMS).forEach(function (cam) {
      v.setCam(cam);
      for (var x = 0; x <= A.w; x += 1.5) for (var y = 0; y <= A.l; y += 2) {
        var p = v.P(x, y, 0), w = v.unproject(p.x, p.y);
        assert(w, cam + ': no hit'); near(w.x, x, 1e-6, cam + ' x'); near(w.y, y, 1e-6, cam + ' y');
        var inX = p.x >= -1 && p.x <= 361, inY = p.y >= 57 && p.y <= 671;
        assert(inY && (inX || y < v.fitY), cam + ': (' + x + ',' + y + ') off screen at ' + p.x.toFixed(1) + ',' + p.y.toFixed(1));
      }
    });
  });

  test('bot vs bot: a P2 match runs to its end', function () {
    var m = MP.Match.create({ mode: 'duel', circles: true, level: 'normal', botBlue: 'normal', seed: 11 });
    var guard = 0;
    while (!m.sim.over && guard++ < 200 / C.dt) MP.Match.update(m, C.dt);
    assert(m.sim.over, 'match did not end');
    var sum = Sim.summary(m.sim);
    assert(sum.players[0].placed + sum.players[1].placed > 4, 'bots barely played');
  });

  // ---------- runner ----------

  function runTests() {
    var out = document.getElementById('tests'), ok = 0, html = '';
    T.forEach(function (t) {
      try { t.fn(); ok++; html += '<div class="ok">✓ ' + t.name + '</div>'; }
      catch (e) { html += '<div class="fail">✗ ' + t.name + ' — ' + e.message + '</div>'; console.error(t.name, e); }
    });
    out.innerHTML = '<p><b>' + ok + ' / ' + T.length + ' passed</b></p>' + html;
    window.TEST_RESULT = { passed: ok, total: T.length };
  }

  // ---------- autoplay ----------

  function playMatch(opts) {
    var m = MP.Match.create(opts), guard = 0;
    while (!m.sim.over && guard++ < 200 / C.dt) MP.Match.update(m, C.dt);
    return Sim.summary(m.sim);
  }

  function runMatrix(n, done) {
    var out = document.getElementById('auto'), cells = [], levels = ['easy', 'normal', 'hard'], modes = [false, true];
    modes.forEach(function (circ) { levels.forEach(function (lv) { cells.push({ circles: circ, blue: 'normal', red: lv }); }); });
    var rows = [], ci = 0, k = 0, agg = null, seed = 100;
    function fresh() { return { n: 0, blue: 0, red: 0, draw: 0, t: 0, timer: 0, hits: 0, own: 0, placed: 0, def: 0, atk: 0, prep: 0, inv: 0, icp: 0, chain: 0, circ: 0 }; }
    function step() {
      if (ci >= cells.length) { window.AUTO_RESULT = rows; if (done) done(rows); return; }
      var cell = cells[ci];
      if (!agg) agg = fresh();
      var sum = playMatch({ mode: 'duel', circles: cell.circles, botBlue: cell.blue, level: cell.red, seed: seed++ });
      agg.n++; agg.t += sum.t; if (sum.reason === 'timer') agg.timer++;
      if (sum.winner === 0) agg.blue++; else if (sum.winner === 1) agg.red++; else agg.draw++;
      sum.players.forEach(function (p) {
        agg.hits += p.hits; agg.own += p.ownGoals; agg.placed += p.placed; agg.def += p.defense; agg.atk += p.attack; agg.prep += p.prep;
        agg.inv += p.invalid; agg.icp += p.intercepts; agg.chain = Math.max(agg.chain, p.longestChain); agg.circ += p.circles;
      });
      k++;
      if (k >= n) { rows.push({ cell: cell, a: agg }); agg = null; k = 0; ci++; render(); }
      setTimeout(step, 0);
    }
    function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; }
    function render() {
      var h = '<table><tr><th>mode</th><th>blue vs red</th><th>n</th><th>B / R / draw</th><th>avg len, s</th><th>by timer</th><th>hits / match</th><th>own goals</th><th>casts / match</th><th>def · atk · prep</th><th>circles</th><th>intercepts</th><th>longest chain</th><th>invalid</th></tr>';
      rows.forEach(function (r) {
        var a = r.a, casts = a.def + a.atk + a.prep;
        h += '<tr><td>' + (r.cell.circles ? 'P2' : 'P1') + '</td><td>' + r.cell.blue + ' vs ' + r.cell.red + '</td><td>' + a.n + '</td><td>' + a.blue + ' / ' + a.red + ' / ' + a.draw +
          '</td><td>' + (a.t / a.n).toFixed(1) + '</td><td>' + pct(a.timer, a.n) + '</td><td>' + (a.hits / a.n).toFixed(1) + '</td><td>' + (a.own / a.n).toFixed(1) +
          '</td><td>' + (a.placed / a.n).toFixed(1) + '</td><td>' + pct(a.def, casts) + ' · ' + pct(a.atk, casts) + ' · ' + pct(a.prep, casts) +
          '</td><td>' + (a.circ / a.n).toFixed(1) + '</td><td>' + (a.icp / a.n).toFixed(1) + '</td><td>' + a.chain + '</td><td>' + a.inv + '</td></tr>';
      });
      out.innerHTML = h + '</table>' + (ci < cells.length ? '<p>running… ' + ci + ' / ' + cells.length + '</p>' : '<p>done</p>');
    }
    render();
    setTimeout(step, 0);
  }

  window.MPTests = { runTests: runTests, runMatrix: runMatrix, playMatch: playMatch };
  document.getElementById('run').addEventListener('click', function () { runMatrix(+document.getElementById('n').value || 4); });
  runTests();
})();
