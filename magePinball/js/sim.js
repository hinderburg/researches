// Authoritative rules: arena, orbs, constructs, crystals, mana, generator, match end.
// Pure data + fixed-step update; no DOM. The trajectory preview and the bot run the very same
// step() on a cloned state (GDD §13: "TrajectoryPreview — the same rules as the simulation").
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var C = MP.CFG, G = MP.G;
  var Sim = MP.Sim = {};

  Sim.crystalPos = function (side) {
    return { x: C.arena.w / 2, y: side === 0 ? C.crystal.inset : C.arena.l - C.crystal.inset };
  };

  // Drawing zone of a mage. Sandbox: the whole arena.
  Sim.zone = function (s, side) {
    var A = C.arena, m = A.margin, mid = A.l / 2;
    if (s.mode === 'sandbox') return { x0: m, x1: A.w - m, y0: m, y1: A.l - m };
    return side === 0
      ? { x0: m, x1: A.w - m, y0: m, y1: mid - A.neutral }
      : { x0: m, x1: A.w - m, y0: mid + A.neutral, y1: A.l - m };
  };

  Sim.inZone = function (z, x, y, pad) {
    pad = pad || 0;
    var e = 1e-6;
    return x >= z.x0 + pad - e && x <= z.x1 - pad + e && y >= z.y0 + pad - e && y <= z.y1 - pad + e;
  };

  Sim.clampToZone = function (z, x, y, pad) {
    pad = pad || 0;
    return { x: G.clamp(x, z.x0 + pad, z.x1 - pad), y: G.clamp(y, z.y0 + pad, z.y1 - pad) };
  };

  Sim.newStats = function () {
    return {
      placed: 0, lines: 0, circles: 0,
      invalid: 0, rejected: 0, cancels: 0,
      defense: 0, attack: 0, prep: 0,
      intercepts: 0, hits: 0, ownGoals: 0, neutralTaken: 0, taken: 0,
      chains: [], gaps: [], lastPlace: null, manaSpent: 0
    };
  };

  // opts: { mode: 'sandbox' | 'duel', circles: bool, seed, firstSide }
  Sim.create = function (opts) {
    opts = opts || {};
    var s = {
      mode: opts.mode === 'sandbox' ? 'sandbox' : 'duel',
      circles: opts.mode === 'sandbox' ? true : !!opts.circles,
      t: 0, over: false, winner: null, endReason: '',
      seed: opts.seed != null ? opts.seed : (Math.random() * 1e9) | 0,
      nextId: 1,
      players: [], orbs: [], constructs: [], events: [],
      predicting: false,
      sandboxOrbs: C.sandbox.orbs
    };
    s.rand = G.rng(s.seed);
    for (var p = 0; p < 2; p++) {
      s.players.push({
        side: p,
        hp: C.match.crystalHp,
        mana: s.mode === 'sandbox' ? C.mana.max : C.mana.start,
        crystal: Sim.crystalPos(p),
        stats: Sim.newStats()
      });
    }
    var first = opts.firstSide != null ? opts.firstSide : (s.rand() < 0.5 ? 0 : 1);
    s.gen = { x: C.arena.w / 2, y: C.arena.l / 2, timer: C.gen.first, period: C.gen.first, k: 0, first: first,
              toward: 0, dx: 0, dy: -1, enabled: opts.noGenerator ? false : true };
    Sim.planEmission(s);
    return s;
  };

  Sim.emit = function (s, e) { e.t = s.t; s.events.push(e); };

  // Next emission direction. Pairs are point-symmetric, so each side faces the same pattern.
  Sim.planEmission = function (s) {
    var g = s.gen, ang;
    var toward = (g.k % 2 === 0) ? g.first : 1 - g.first;
    if (s.mode === 'sandbox') ang = (15 + s.rand() * 35) * (s.rand() < 0.5 ? -1 : 1);
    else ang = C.gen.angles[Math.floor(g.k / 2) % C.gen.angles.length];
    var a = ang * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
    if (toward === 1) { dx = -dx; dy = -dy; }
    g.toward = toward; g.dx = dx; g.dy = dy;
  };

  Sim.spawnOrb = function (s, x, y, dx, dy) {
    var o = {
      id: s.nextId++, x: x, y: y, vx: dx * C.orb.speed, vy: dy * C.orb.speed, r: C.orb.r,
      charge: 1, owner: -1, age: 0, life: C.orb.life, held: 0, dead: false,
      chain: 0, chainOwner: -1, touches: 0
    };
    s.orbs.push(o);
    Sim.emit(s, { type: 'spawn', oid: o.id, x: x, y: y });
    return o;
  };

  Sim.orbById = function (s, id) {
    for (var i = 0; i < s.orbs.length; i++) if (s.orbs[i].id === id) return s.orbs[i];
    return null;
  };

  Sim.step = function (s, dt) {
    if (s.over) return;
    s.t += dt;
    if (!s.predicting) {
      if (s.mode !== 'sandbox') {
        for (var p = 0; p < 2; p++) {
          var P = s.players[p];
          P.mana = Math.min(C.mana.max, P.mana + C.mana.regen * dt);
        }
      }
      if (s.gen.enabled) Sim.stepGen(s, dt);
    }
    Sim.stepConstructs(s, dt);
    Sim.stepOrbs(s, dt);
    if (!s.predicting && s.mode !== 'sandbox') Sim.checkEnd(s);
  };

  Sim.stepGen = function (s, dt) {
    var g = s.gen;
    g.timer -= dt;
    if (g.timer > 0) return;
    var cap = s.mode === 'sandbox' ? s.sandboxOrbs : C.orb.maxOnField;
    if (s.orbs.length >= cap) { g.timer = 0; return; }
    Sim.spawnOrb(s, g.x + g.dx * 0.3, g.y + g.dy * 0.3, g.dx, g.dy);
    g.k++;
    Sim.planEmission(s);
    g.timer = g.period = s.mode === 'sandbox' ? C.gen.sandboxInterval : C.gen.interval;
  };

  Sim.stepConstructs = function (s, dt) {
    var list = s.constructs, i;
    for (i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.dying) { c.dieT += dt; continue; }
      c.age += dt;
      if (c.type === 'circle' && c.holding) {
        var o = Sim.orbById(s, c.holding);
        if (!o) c.holding = 0;
        else {
          var k = Math.min(1, dt * 8);
          o.x += (c.x - o.x) * k; o.y += (c.y - o.y) * k;
          c.holdT += dt;
          if (c.holdT >= C.circle.hold || c.age >= c.life) Sim.release(s, c, o);
        }
      }
      if (!c.dying && c.age >= c.life) {
        c.dying = true; c.dieT = 0;
        Sim.emit(s, { type: 'expire', cid: c.id, owner: c.owner });
      }
    }
    var w = 0;
    for (i = 0; i < list.length; i++) if (!(list[i].dying && list[i].dieT >= 0.35)) list[w++] = list[i];
    list.length = w;
  };

  Sim.release = function (s, c, o) {
    o.held = 0;
    o.x = c.x; o.y = c.y;
    o.vx = c.ex * C.orb.speed; o.vy = c.ey * C.orb.speed;
    if (C.circle.recharge) o.charge = 1;
    o.age = 0;
    c.holding = 0; c.used = true; c.dying = true; c.dieT = 0;
    Sim.emit(s, { type: 'release', cid: c.id, oid: o.id, owner: c.owner, x: c.x, y: c.y, dx: c.ex, dy: c.ey });
  };

  Sim.stepOrbs = function (s, dt) {
    var orbs = s.orbs, i;
    for (i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      if (o.held || o.dead) continue;
      var sp = Math.sqrt(o.vx * o.vx + o.vy * o.vy);
      var n = Math.max(1, Math.ceil(sp * dt / (o.r * 0.5)));
      var h = dt / n;
      for (var k = 0; k < n && !o.dead && !o.held; k++) {
        o.x += o.vx * h; o.y += o.vy * h;
        Sim.collideWalls(s, o);
        Sim.collideLines(s, o);
        Sim.collideCircles(s, o);
        if (s.mode !== 'sandbox') Sim.collideCrystals(s, o);
      }
      if (o.dead || o.held) continue;
      o.age += dt;
      if (o.age >= o.life || o.charge < C.orb.minCharge - 1e-9) {
        o.dead = true;
        Sim.emit(s, { type: 'fade', oid: o.id, x: o.x, y: o.y, owner: o.owner });
      }
    }
    var w = 0;
    for (i = 0; i < orbs.length; i++) if (!orbs[i].dead) orbs[w++] = orbs[i];
    orbs.length = w;
  };

  Sim.collideWalls = function (s, o) {
    var A = C.arena, r = o.r, hit = false;
    if (o.x < r && o.vx < 0) { o.x = r; o.vx = -o.vx; hit = true; }
    else if (o.x > A.w - r && o.vx > 0) { o.x = A.w - r; o.vx = -o.vx; hit = true; }
    if (o.y < r && o.vy < 0) { o.y = r; o.vy = -o.vy; hit = true; }
    else if (o.y > A.l - r && o.vy > 0) { o.y = A.l - r; o.vy = -o.vy; hit = true; }
    if (hit) {
      o.charge *= 1 - C.orb.lossWall;
      Sim.emit(s, { type: 'wall', oid: o.id, x: o.x, y: o.y, owner: o.owner });
    }
  };

  // Lines are two-sided mirrors: reflection about the normal at the closest point.
  Sim.collideLines = function (s, o) {
    var cs = s.constructs, reach = o.r + C.line.half;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.type !== 'line' || c.dying) continue;
      if (o.x < c.bx0 - reach || o.x > c.bx1 + reach || o.y < c.by0 - reach || o.y > c.by1 + reach) continue;
      var pts = c.pts, bd = Infinity, bx = 0, by = 0, bs = 0;
      for (var j = 0; j + 1 < pts.length; j++) {
        var q = G.closestOnSeg(o.x, o.y, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y);
        var d = G.dist(o.x, o.y, q.x, q.y);
        if (d < bd) { bd = d; bx = q.x; by = q.y; bs = j; }
      }
      if (bd >= reach) continue;
      var nx, ny;
      if (bd > 1e-6) { nx = (o.x - bx) / bd; ny = (o.y - by) / bd; }
      else {
        var t = G.norm(pts[bs + 1].x - pts[bs].x, pts[bs + 1].y - pts[bs].y);
        nx = -t.y; ny = t.x;
        if (o.vx * nx + o.vy * ny > 0) { nx = -nx; ny = -ny; }
      }
      var vn = o.vx * nx + o.vy * ny;
      if (vn >= 0) continue;
      o.vx -= 2 * vn * nx; o.vy -= 2 * vn * ny;
      o.x = bx + nx * (reach + 1e-4); o.y = by + ny * (reach + 1e-4);
      o.charge *= 1 - C.orb.lossLine;
      Sim.touch(s, o, c, 'bounce');
    }
  };

  Sim.collideCircles = function (s, o) {
    var cs = s.constructs;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c.type !== 'circle' || c.dying || c.holding || c.used) continue;
      if (G.dist(o.x, o.y, c.x, c.y) < c.r) {
        o.held = c.id; o.vx = 0; o.vy = 0;
        c.holding = o.id; c.holdT = 0;
        Sim.touch(s, o, c, 'capture');
        return;
      }
    }
  };

  Sim.collideCrystals = function (s, o) {
    for (var p = 0; p < 2; p++) {
      var P = s.players[p], cr = P.crystal;
      if (G.dist(o.x, o.y, cr.x, cr.y) >= o.r + C.crystal.r) continue;
      o.dead = true;
      var ev = { type: 'hit', side: p, oid: o.id, by: o.owner, ownGoal: o.owner === p, x: o.x, y: o.y,
                 chain: o.chainOwner === o.owner ? o.chain : 0 };
      if (!s.predicting) {
        P.hp = Math.max(0, P.hp - C.match.damage);
        P.stats.taken++;
        if (o.owner === 1 - p) { var st = s.players[o.owner].stats; st.hits++; st.chains.push(ev.chain); }
        else if (o.owner === p) P.stats.ownGoals++;
        else P.stats.neutralTaken++;
      }
      Sim.emit(s, ev);
      return;
    }
  };

  // Any construct contact recolours the orb to its owner (colour = last influence, GDD §5).
  Sim.touch = function (s, o, c, kind) {
    if (!s.predicting && s.mode !== 'sandbox' && o.owner === 1 - c.owner) s.players[c.owner].stats.intercepts++;
    if (o.chainOwner === c.owner) o.chain++; else { o.chainOwner = c.owner; o.chain = 1; }
    o.owner = c.owner; o.touches++;
    c.hits++;
    Sim.emit(s, { type: kind, oid: o.id, cid: c.id, owner: c.owner, x: o.x, y: o.y });
  };

  Sim.checkEnd = function (s) {
    var a = s.players[0].hp, b = s.players[1].hp;
    if (a <= 0 || b <= 0) { Sim.finish(s, a <= 0 && b <= 0 ? -1 : (a <= 0 ? 1 : 0), 'crystal'); return; }
    if (s.t >= C.match.duration - 1e-9) Sim.finish(s, a === b ? -1 : (a > b ? 0 : 1), 'timer');
  };

  Sim.finish = function (s, winner, reason) {
    s.over = true; s.winner = winner; s.endReason = reason;
    Sim.emit(s, { type: 'end', winner: winner, reason: reason });
  };

  // ---------- constructs ----------

  Sim.limit = function (s) { return s.mode === 'sandbox' ? C.sandbox.limit : C.limit; };

  Sim.active = function (s, owner) {
    var n = 0;
    for (var i = 0; i < s.constructs.length; i++) {
      var c = s.constructs[i];
      if (c.owner === owner && !c.dying) n++;
    }
    return n;
  };

  Sim.slotFreeIn = function (s, owner) {
    var best = Infinity;
    for (var i = 0; i < s.constructs.length; i++) {
      var c = s.constructs[i];
      if (c.owner === owner && !c.dying) best = Math.min(best, c.life - c.age);
    }
    return best;
  };

  Sim.costOf = function (s, shape) {
    if (s.mode === 'sandbox') return 0;
    if (shape.type === 'circle') return C.circle.cost;
    return Math.max(1, Math.ceil(shape.len / C.line.lenPerMana - 1e-9));
  };

  Sim.addConstruct = function (s, owner, shape) {
    var sb = s.mode === 'sandbox';
    var c = { id: s.nextId++, type: shape.type, owner: owner, age: 0, dying: false, dieT: 0, hits: 0, born: s.t };
    if (shape.type === 'line') {
      c.pts = shape.pts; c.len = shape.len;
      c.life = sb ? C.sandbox.lineLife : C.line.life;
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (var i = 0; i < c.pts.length; i++) {
        var p = c.pts[i];
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
      c.bx0 = x0; c.bx1 = x1; c.by0 = y0; c.by1 = y1;
    } else {
      c.x = shape.x; c.y = shape.y; c.r = shape.r; c.ex = shape.ex; c.ey = shape.ey;
      c.life = sb ? C.sandbox.circleLife : C.circle.life;
      c.holding = 0; c.holdT = 0; c.used = false;
    }
    s.constructs.push(c);
    return c;
  };

  // Rule check for a resolved shape. Never mutates state.
  Sim.validate = function (s, owner, shape) {
    if (s.over) return { ok: false, reason: 'over' };
    if (!shape || shape.type === 'invalid') return { ok: false, reason: shape ? shape.reason : 'short' };
    if (shape.type === 'circle' && !s.circles) return { ok: false, reason: 'nocircle' };
    var cost = Sim.costOf(s, shape);
    if (Sim.active(s, owner) >= Sim.limit(s)) return { ok: false, reason: 'slots', freeIn: Sim.slotFreeIn(s, owner), cost: cost };
    if (s.players[owner].mana + 1e-9 < cost) return { ok: false, reason: 'mana', cost: cost };
    var z = Sim.zone(s, owner), i, o, p, cr;
    if (shape.type === 'line') {
      if (shape.len < C.line.minLen) return { ok: false, reason: 'short', cost: cost };
      for (i = 0; i < shape.pts.length; i++) {
        if (!Sim.inZone(z, shape.pts[i].x, shape.pts[i].y)) return { ok: false, reason: 'zone', cost: cost };
      }
      for (i = 0; i < s.orbs.length; i++) {
        o = s.orbs[i];
        if (G.polyDist(o.x, o.y, shape.pts) < o.r + C.line.half + 0.08) return { ok: false, reason: 'orb', cost: cost };
      }
      if (s.mode !== 'sandbox') {
        for (p = 0; p < 2; p++) {
          cr = s.players[p].crystal;
          if (G.polyDist(cr.x, cr.y, shape.pts) < C.crystal.r + 0.15) return { ok: false, reason: 'crystal', cost: cost };
        }
      }
      if (G.polyDist(s.gen.x, s.gen.y, shape.pts) < C.gen.r + 0.1) return { ok: false, reason: 'gen', cost: cost };
    } else {
      if (!Sim.inZone(z, shape.x, shape.y, shape.r * 0.999)) return { ok: false, reason: 'zone', cost: cost };
      for (i = 0; i < s.orbs.length; i++) {
        o = s.orbs[i];
        if (G.dist(o.x, o.y, shape.x, shape.y) < shape.r + o.r + 0.05) return { ok: false, reason: 'orb', cost: cost };
      }
      if (s.mode !== 'sandbox') {
        for (p = 0; p < 2; p++) {
          cr = s.players[p].crystal;
          if (G.dist(cr.x, cr.y, shape.x, shape.y) < shape.r + C.crystal.r + 0.1) return { ok: false, reason: 'crystal', cost: cost };
        }
      }
      if (G.dist(s.gen.x, s.gen.y, shape.x, shape.y) < shape.r + C.gen.r + 0.1) return { ok: false, reason: 'gen', cost: cost };
    }
    return { ok: true, cost: cost };
  };

  // Validate, classify, pay and build. Mana is spent only for a valid shape (GDD §7).
  Sim.place = function (s, owner, shape) {
    var v = Sim.validate(s, owner, shape);
    if (!v.ok) { Sim.noteInvalid(s, owner, v.reason); return v; }
    var kind = s.mode === 'sandbox' ? 'prep' : Sim.classify(s, owner, shape);
    var P = s.players[owner];
    P.mana -= v.cost;
    var c = Sim.addConstruct(s, owner, shape);
    c.kind = kind;
    var st = P.stats;
    st.placed++;
    st[shape.type === 'line' ? 'lines' : 'circles']++;
    st[kind]++;
    st.manaSpent += v.cost;
    if (st.lastPlace != null) st.gaps.push(s.t - st.lastPlace);
    st.lastPlace = s.t;
    Sim.emit(s, { type: 'place', cid: c.id, owner: owner, kind: kind });
    v.construct = c; v.kind = kind;
    return v;
  };

  Sim.noteInvalid = function (s, owner, reason) {
    if (reason === 'over') return;
    var st = s.players[owner].stats;
    if (reason === 'slots' || reason === 'mana') st.rejected++; else st.invalid++;
    Sim.emit(s, { type: 'invalid', owner: owner, reason: reason });
  };

  // defense: removes a predicted hit on own crystal; attack: adds a predicted hit on the foe;
  // prep: neither within the horizon — a construct made for later (GDD §9 key criterion).
  Sim.classify = function (s, owner, shape) {
    var H = 4, foe = 1 - owner;
    var before = Sim.predict(s, H), after = Sim.predict(s, H, { owner: owner, shape: shape });
    function ids(list) { var m = {}; for (var i = 0; i < list.length; i++) m[list[i].oid] = 1; return m; }
    var thrB = ids(before.hits[owner]), thrA = ids(after.hits[owner]), k;
    for (k in thrB) if (!thrA[k]) return 'defense';
    var atkB = ids(before.hits[foe]), atkA = ids(after.hits[foe]);
    for (k in atkA) if (!atkB[k]) return 'attack';
    return 'prep';
  };

  // ---------- prediction ----------

  Sim.clone = function (s) {
    var c = {
      mode: s.mode, circles: s.circles, t: s.t, over: false, winner: null, endReason: '',
      predicting: true, nextId: s.nextId, players: [], orbs: [], constructs: [], events: [],
      gen: s.gen, sandboxOrbs: s.sandboxOrbs, seed: s.seed, rand: s.rand
    };
    for (var p = 0; p < 2; p++) {
      var P = s.players[p];
      c.players.push({ side: p, hp: P.hp, mana: P.mana, crystal: P.crystal, stats: null });
    }
    var i;
    for (i = 0; i < s.orbs.length; i++) c.orbs.push(Object.assign({}, s.orbs[i]));
    for (i = 0; i < s.constructs.length; i++) c.constructs.push(Object.assign({}, s.constructs[i]));
    return c;
  };

  // Simulates existing orbs forward (no new spawns, no mana) with an optional extra construct.
  // focus: stop as soon as that orb is gone (bot search speed-up).
  Sim.predict = function (s, horizon, extra, focus) {
    var c = Sim.clone(s), t0 = s.t, cid = 0, i;
    if (extra) cid = Sim.addConstruct(c, extra.owner, extra.shape).id;
    var paths = {};
    for (i = 0; i < c.orbs.length; i++) paths[c.orbs[i].id] = [{ x: c.orbs[i].x, y: c.orbs[i].y, t: 0 }];
    var steps = Math.ceil(horizon / C.dt - 1e-9);
    for (var k = 1; k <= steps; k++) {
      Sim.step(c, C.dt);
      if (k % 2 === 0 || k === steps) {
        for (i = 0; i < c.orbs.length; i++) {
          var o = c.orbs[i], pa = paths[o.id];
          if (pa) pa.push({ x: o.x, y: o.y, t: c.t - t0 });
        }
      }
      if (!c.orbs.length) break;
      if (focus && !Sim.orbById(c, focus)) break;
    }
    var hits = [[], []];
    for (i = 0; i < c.events.length; i++) {
      var e = c.events[i];
      e.t -= t0;
      if (e.type === 'hit') hits[e.side].push(e);
    }
    return { paths: paths, events: c.events, cid: cid, hits: hits, state: c };
  };

  // ---------- reporting ----------

  Sim.summary = function (s) {
    function avg(a) { if (!a.length) return 0; var t = 0; for (var i = 0; i < a.length; i++) t += a[i]; return t / a.length; }
    function max(a) { var m = 0; for (var i = 0; i < a.length; i++) m = Math.max(m, a[i]); return m; }
    var out = { mode: s.mode, circles: s.circles, seed: s.seed, t: +s.t.toFixed(2), winner: s.winner, reason: s.endReason, players: [] };
    for (var p = 0; p < 2; p++) {
      var P = s.players[p], st = P.stats;
      out.players.push({
        hp: P.hp, hits: st.hits, ownGoals: st.ownGoals, neutralTaken: st.neutralTaken, taken: st.taken,
        placed: st.placed, lines: st.lines, circles: st.circles,
        defense: st.defense, attack: st.attack, prep: st.prep,
        intercepts: st.intercepts, longestChain: max(st.chains),
        invalid: st.invalid, rejected: st.rejected, cancels: st.cancels,
        avgGap: +avg(st.gaps).toFixed(2), manaSpent: st.manaSpent
      });
    }
    return out;
  };
})();
