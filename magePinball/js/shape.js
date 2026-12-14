// ShapeResolver: turns a finger stroke (world points, already inside the zone) into a construct shape.
// tool 'line'   — the stroke simplified to at most C.line.maxSegs segments (a bent mirror);
// tool 'circle' — icon mode: circle at the touch point, dragging away sets the exit;
// tool 'auto'   — a closed loop becomes a circle (a tail drawn after closing aims the exit), anything else a line.
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var C = MP.CFG, G = MP.G, Sim = MP.Sim;
  var Shape = MP.Shape = {};

  Shape.resolve = function (s, owner, raw, tool) {
    if (!raw || !raw.length) return { type: 'invalid', reason: 'short' };
    var shape;
    if (tool === 'circle') shape = Shape.iconCircle(s, owner, raw);
    else if (tool === 'auto' && s.circles) shape = Shape.detectCircle(s, owner, raw) || Shape.line(raw);
    else shape = Shape.line(raw);
    if (shape.type !== 'invalid') shape.cost = Sim.costOf(s, shape);
    return shape;
  };

  Shape.line = function (raw) {
    if (raw.length < 2) return { type: 'invalid', reason: 'short', pts: raw.slice(), len: 0 };
    var rs = G.resample(raw, 0.1), eps = 0.18, pts = G.rdp(rs, eps);
    while (pts.length - 1 > C.line.maxSegs) { eps *= 1.4; pts = G.rdp(rs, eps); }
    pts = Shape.dropShort(pts, 0.3);
    var len = G.polyLen(pts);
    if (pts.length < 2 || len < C.line.minLen) return { type: 'invalid', reason: 'short', pts: pts, len: len };
    return { type: 'line', pts: pts, len: len };
  };

  // Removes segments shorter than minSeg; the end points always survive.
  Shape.dropShort = function (pts, minSeg) {
    if (pts.length < 3) return pts;
    var out = [pts[0]];
    for (var i = 1; i < pts.length - 1; i++) {
      var a = out[out.length - 1];
      if (G.dist(a.x, a.y, pts[i].x, pts[i].y) >= minSeg) out.push(pts[i]);
    }
    var end = pts[pts.length - 1], prev = out[out.length - 1];
    if (out.length > 1 && G.dist(prev.x, prev.y, end.x, end.y) < minSeg) out.pop();
    out.push(end);
    return out;
  };

  Shape.exitDir = function (s, owner, cx, cy, dx, dy) {
    if (Math.sqrt(dx * dx + dy * dy) >= 0.5) { var n = G.norm(dx, dy); n.aimed = true; return n; }
    var t = s.mode === 'sandbox' ? { x: cx, y: owner === 0 ? C.arena.l : 0 } : s.players[1 - owner].crystal;
    var d = G.norm(t.x - cx, t.y - cy);
    d.aimed = false;
    return d;
  };

  Shape.iconCircle = function (s, owner, raw) {
    var r = C.circle.r, z = Sim.zone(s, owner);
    var c = Sim.clampToZone(z, raw[0].x, raw[0].y, r);
    var last = raw[raw.length - 1];
    var e = Shape.exitDir(s, owner, c.x, c.y, last.x - raw[0].x, last.y - raw[0].y);
    return { type: 'circle', x: c.x, y: c.y, r: r, ex: e.x, ey: e.y, aimed: e.aimed };
  };

  Shape.detectCircle = function (s, owner, raw) {
    var rs = G.resample(raw, 0.1);
    if (rs.length < 14) return null;
    var cum = 0, j = -1, i;
    for (i = 1; i < rs.length; i++) {
      cum += G.dist(rs[i - 1].x, rs[i - 1].y, rs[i].x, rs[i].y);
      if (cum >= 2.4 && G.dist(rs[i].x, rs[i].y, rs[0].x, rs[0].y) < 0.6) { j = i; break; }
    }
    if (j < 0) return null;
    var loop = rs.slice(0, j + 1), cx = 0, cy = 0;
    for (i = 0; i < loop.length; i++) { cx += loop[i].x; cy += loop[i].y; }
    cx /= loop.length; cy /= loop.length;
    var mr = 0;
    for (i = 0; i < loop.length; i++) mr += G.dist(loop[i].x, loop[i].y, cx, cy);
    mr /= loop.length;
    var dev = 0;
    for (i = 0; i < loop.length; i++) { var d = G.dist(loop[i].x, loop[i].y, cx, cy) - mr; dev += d * d; }
    dev = Math.sqrt(dev / loop.length) / Math.max(mr, 1e-6);
    if (mr < 0.45 || dev > 0.3) return null;
    var turn = 0;
    for (i = 2; i < loop.length; i++) {
      var a1 = Math.atan2(loop[i - 1].y - loop[i - 2].y, loop[i - 1].x - loop[i - 2].x);
      var a2 = Math.atan2(loop[i].y - loop[i - 1].y, loop[i].x - loop[i - 1].x);
      var da = a2 - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      turn += da;
    }
    if (Math.abs(turn) < 1.6 * Math.PI) return null;
    var r = G.clamp(mr, C.circle.rMin, C.circle.rMax);
    var c = Sim.clampToZone(Sim.zone(s, owner), cx, cy, r);
    var tail = rs.slice(j), e;
    if (G.polyLen(tail) >= 0.6) {
      var end = tail[tail.length - 1];
      e = Shape.exitDir(s, owner, c.x, c.y, end.x - c.x, end.y - c.y);
    } else e = Shape.exitDir(s, owner, c.x, c.y, 0, 0);
    return { type: 'circle', x: c.x, y: c.y, r: r, ex: e.x, ey: e.y, aimed: e.aimed };
  };
})();
