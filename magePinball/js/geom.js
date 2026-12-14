// 2D geometry helpers for the arena plane.
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var G = MP.G = {};

  G.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

  G.dist = function (ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    return Math.sqrt(dx * dx + dy * dy);
  };

  G.norm = function (x, y) {
    var l = Math.sqrt(x * x + y * y);
    return l > 1e-9 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
  };

  G.rotate = function (x, y, a) {
    var c = Math.cos(a), s = Math.sin(a);
    return { x: x * c - y * s, y: x * s + y * c };
  };

  G.closestOnSeg = function (px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = 0;
    if (l2 > 1e-12) {
      t = ((px - ax) * dx + (py - ay) * dy) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
    }
    return { x: ax + dx * t, y: ay + dy * t, t: t };
  };

  G.segDist = function (px, py, ax, ay, bx, by) {
    var c = G.closestOnSeg(px, py, ax, ay, bx, by);
    return G.dist(px, py, c.x, c.y);
  };

  G.polyDist = function (px, py, pts) {
    var best = Infinity;
    for (var i = 0; i + 1 < pts.length; i++) {
      var d = G.segDist(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      if (d < best) best = d;
    }
    if (pts.length === 1) best = G.dist(px, py, pts[0].x, pts[0].y);
    return best;
  };

  G.polyLen = function (pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += G.dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    return L;
  };

  G.reflect = function (vx, vy, nx, ny) {
    var d = vx * nx + vy * ny;
    return { x: vx - 2 * d * nx, y: vy - 2 * d * ny };
  };

  // Points every `step` units along the polyline (first and last points kept).
  G.resample = function (pts, step) {
    if (pts.length < 2) return pts.map(function (p) { return { x: p.x, y: p.y }; });
    var out = [{ x: pts[0].x, y: pts[0].y }], acc = 0, px = pts[0].x, py = pts[0].y;
    for (var i = 1; i < pts.length; i++) {
      var qx = pts[i].x, qy = pts[i].y, d = G.dist(px, py, qx, qy);
      while (d > 0 && acc + d >= step) {
        var k = (step - acc) / d;
        px += (qx - px) * k; py += (qy - py) * k;
        out.push({ x: px, y: py });
        d = G.dist(px, py, qx, qy); acc = 0;
      }
      acc += d; px = qx; py = qy;
    }
    var last = pts[pts.length - 1], tail = out[out.length - 1];
    if (G.dist(tail.x, tail.y, last.x, last.y) > step * 0.3) out.push({ x: last.x, y: last.y });
    return out;
  };

  // Ramer–Douglas–Peucker simplification.
  G.rdp = function (pts, eps) {
    if (pts.length < 3) return pts.map(function (p) { return { x: p.x, y: p.y }; });
    var keep = new Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = true;
    while (stack.length) {
      var r = stack.pop(), a = r[0], b = r[1], maxD = -1, idx = -1;
      for (var i = a + 1; i < b; i++) {
        var d = G.segDist(pts[i].x, pts[i].y, pts[a].x, pts[a].y, pts[b].x, pts[b].y);
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (idx > 0 && maxD > eps) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
    }
    var out = [];
    for (var j = 0; j < pts.length; j++) if (keep[j]) out.push({ x: pts[j].x, y: pts[j].y });
    return out;
  };

  // Deterministic PRNG (mulberry32).
  G.rng = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
})();
