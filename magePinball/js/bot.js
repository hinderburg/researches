// Scripted bot (GDD §12 P1: "a simple scripted bot"). It reads the field through the same
// prediction the player sees, draws its stroke over visible time (the stroke is shown in the arena
// before it materialises), and plays either side, so bot-vs-bot autoplay uses the same code.
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var C = MP.CFG, G = MP.G, Sim = MP.Sim;

  function Bot(side, level, seed) {
    this.side = side;
    this.level = C.bots[level] ? level : 'normal';
    this.L = C.bots[this.level];
    this.rand = G.rng((seed || 1) ^ (side ? 0x9e3779b9 : 0x85ebca6b));
    this.cool = 1.2 + this.rand() * 0.6;
    this.stroke = null;
  }
  MP.Bot = Bot;

  Bot.prototype.update = function (s, dt) {
    if (s.over) { this.stroke = null; return; }
    if (this.stroke) {
      this.stroke.t += dt;
      if (this.stroke.t >= this.stroke.dur) {
        Sim.place(s, this.side, this.stroke.shape);
        this.stroke = null;
        this.cool = this.L.think * (0.6 + 0.6 * this.rand());
      }
      return;
    }
    this.cool -= dt;
    if (this.cool > 0) return;
    this.cool = this.L.think * (0.7 + 0.6 * this.rand());
    var plan = this.think(s);
    if (plan) {
      this.stroke = { shape: plan.shape, t: 0, purpose: plan.purpose,
                      dur: this.L.drawTime * (plan.shape.type === 'circle' ? 1.2 : 1) };
    }
  };

  Bot.prototype.noise = function () {
    var g = this.rand() + this.rand() + this.rand() - 1.5;         // ~N(0, 0.5)
    return g * 2 * this.L.noise * Math.PI / 180;
  };

  Bot.prototype.think = function (s) {
    var me = this.side, foe = 1 - me, P = s.players[me];
    if (Sim.active(s, me) >= Sim.limit(s) || P.mana < 1) return null;
    var pred = Sim.predict(s, 4.5);
    var lead = this.L.drawTime + 0.45;
    var threats = pred.hits[me].slice().sort(function (a, b) { return a.t - b.t; });
    var i, plan;

    for (i = 0; i < threats.length; i++) {
      if (this.rand() > this.L.defend) break;
      plan = this.planLine(s, pred, threats[i].oid, 'defense', lead, threats[i].t);
      if (plan) return plan;
    }

    if (s.circles && P.mana >= C.circle.cost + 1 && this.rand() < this.L.circleRate) {
      plan = this.planCircle(s, pred, lead);
      if (plan) return plan;
    }

    if (P.mana >= this.L.attackMana) {
      var foeHits = {};
      for (i = 0; i < pred.hits[foe].length; i++) foeHits[pred.hits[foe][i].oid] = 1;
      var orbs = s.orbs.slice().sort(function (a, b) { return Bot.enterTime(s, pred, a.id, me) - Bot.enterTime(s, pred, b.id, me); });
      for (i = 0; i < orbs.length; i++) {
        var o = orbs[i];
        if (o.held || foeHits[o.id]) continue;
        plan = this.planLine(s, pred, o.id, 'attack', lead, null);
        if (plan) return plan;
      }
    }
    return null;
  };

  // Seconds until the orb's predicted path enters my zone (Infinity if never within the horizon).
  Bot.enterTime = function (s, pred, oid, me) {
    var path = pred.paths[oid], z = Sim.zone(s, me);
    if (!path) return Infinity;
    for (var i = 0; i < path.length; i++) if (Sim.inZone(z, path[i].x, path[i].y)) return path[i].t;
    return Infinity;
  };

  // Aim points: the foe crystal straight, or banked off either side wall.
  Bot.targets = function (cr) {
    var W = C.arena.w;
    return [{ x: cr.x, y: cr.y }, { x: -cr.x, y: cr.y }, { x: 2 * W - cr.x, y: cr.y }];
  };

  // A straight mirror that turns direction din into dout when the orb's centre is at p.
  // The mirror sits one reach (orb radius + half thickness) beyond p along its normal, so the
  // orb meets the middle of the segment, not an end cap, even at grazing angles.
  Bot.mirrorLine = function (s, me, p, din, dout, half, rot) {
    var nx = din.x - dout.x, ny = din.y - dout.y, nl = Math.sqrt(nx * nx + ny * ny);
    if (nl < 0.15) return null;
    nx /= nl; ny /= nl;
    var reach = C.orb.r + C.line.half, qx = p.x + nx * reach, qy = p.y + ny * reach;
    if (rot) { var r = G.rotate(nx, ny, rot); nx = r.x; ny = r.y; }
    var tx = -ny, ty = nx, z = Sim.zone(s, me);
    var a = Sim.clampToZone(z, qx - tx * half, qy - ty * half);
    var b = Sim.clampToZone(z, qx + tx * half, qy + ty * half);
    var len = G.dist(a.x, a.y, b.x, b.y);
    if (len < C.line.minLen) return null;
    var shape = { type: 'line', pts: [a, b], len: len };
    shape.cost = Sim.costOf(s, shape);
    return shape;
  };

  function hitsSide(res, side, oid) {
    var h = res.hits[side];
    for (var i = 0; i < h.length; i++) if (h[i].oid === oid) return true;
    return false;
  }

  Bot.prototype.planLine = function (s, pred, oid, purpose, lead, tEnd) {
    var me = this.side, foe = 1 - me, path = pred.paths[oid];
    if (!path || path.length < 3) return null;
    var z = Sim.zone(s, me), myC = s.players[me].crystal, foeC = s.players[foe].crystal;
    var aims = Bot.targets(foeC);
    if (purpose === 'defense') {
      var side = me === 0 ? 1 : -1;               // sideways escapes as a fallback
      aims.push({ x: -50, y: myC.y + side * 20 }, { x: C.arena.w + 50, y: myC.y + side * 20 });
    }
    var half = 1.0 + this.rand() * 0.3, nextT = lead, tries = 0, best = null, bestScore = -1;
    for (var i = 1; i < path.length && tries < 7; i++) {
      var p = path[i];
      if (p.t < nextT) continue;
      if (tEnd != null && p.t > tEnd - 0.08) break;
      if (p.t > lead + 2.6) break;
      if (!Sim.inZone(z, p.x, p.y, 0.3) || G.dist(p.x, p.y, myC.x, myC.y) < C.crystal.r + 1.0) continue;
      nextT = p.t + 0.3; tries++;
      var q = path[i - 1], din = G.norm(p.x - q.x, p.y - q.y);
      if (!din.x && !din.y) continue;
      for (var k = 0; k < aims.length; k++) {
        var dout = G.norm(aims[k].x - p.x, aims[k].y - p.y);
        var shape = Bot.mirrorLine(s, me, p, din, dout, half);
        if (!shape || !Sim.validate(s, me, shape).ok) continue;
        var res = Sim.predict(s, 4.5, { owner: me, shape: shape }, oid);
        var score = 0;
        if (purpose === 'defense') {
          if (hitsSide(res, me, oid)) continue;
          score = 1 + (hitsSide(res, foe, oid) ? 2 : 0);
        } else {
          if (!hitsSide(res, foe, oid) || hitsSide(res, me, oid)) continue;
          score = 3;
        }
        if (k === 0) score += 0.5;               // prefer a straight shot: easier to read
        if (score > bestScore) {
          bestScore = score;
          best = { din: din, dout: dout, p: p, half: half };
        }
        if (bestScore >= 3) break;
      }
      if (bestScore >= 3) break;
    }
    if (!best) return null;
    var final = Bot.mirrorLine(s, me, best.p, best.din, best.dout, best.half, this.noise());
    if (!final || !Sim.validate(s, me, final).ok) return null;
    return { shape: final, purpose: purpose };
  };

  Bot.prototype.planCircle = function (s, pred, lead) {
    var me = this.side, foe = 1 - me, z = Sim.zone(s, me), r = C.circle.r;
    var foeC = s.players[foe].crystal, myC = s.players[me].crystal;
    for (var oi = 0; oi < s.orbs.length; oi++) {
      var o = s.orbs[oi], path = pred.paths[o.id];
      if (o.held || !path) continue;
      var nextT = lead + 0.2, tries = 0;
      for (var i = 0; i < path.length && tries < 4; i++) {
        var p = path[i];
        if (p.t < nextT) continue;
        if (p.t > lead + 2.4) break;
        if (!Sim.inZone(z, p.x, p.y, r)) continue;
        if (G.dist(p.x, p.y, myC.x, myC.y) < r + C.crystal.r + 0.4) continue;
        nextT = p.t + 0.35; tries++;
        var aims = Bot.targets(foeC);
        for (var k = 0; k < aims.length; k++) {
          var e = G.norm(aims[k].x - p.x, aims[k].y - p.y);
          var shape = { type: 'circle', x: p.x, y: p.y, r: r, ex: e.x, ey: e.y, aimed: true };
          shape.cost = Sim.costOf(s, shape);
          if (!Sim.validate(s, me, shape).ok) continue;
          var res = Sim.predict(s, 4.5 + C.circle.hold, { owner: me, shape: shape }, o.id);
          if (!hitsSide(res, foe, o.id) || hitsSide(res, me, o.id)) continue;
          var n = G.rotate(e.x, e.y, this.noise());
          shape.ex = n.x; shape.ey = n.y;
          return { shape: shape, purpose: 'circle' };
        }
      }
    }
    return null;
  };

  // A match = simulation + bots. Sandbox has no bots.
  MP.Match = {
    create: function (opts) {
      var s = Sim.create(opts), bots = [null, null];
      if (s.mode !== 'sandbox') {
        bots[1] = new Bot(1, opts.level || 'normal', s.seed);
        if (opts.botBlue) bots[0] = new Bot(0, opts.botBlue, s.seed + 17);
      }
      return { sim: s, bots: bots, opts: opts };
    },
    update: function (m, dt) {
      for (var i = 0; i < 2; i++) if (m.bots[i]) m.bots[i].update(m.sim, dt);
      Sim.step(m.sim, dt);
    }
  };
})();
