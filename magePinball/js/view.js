// Presentation only (GDD §13 "Presentation"): a pinhole camera over the flat arena plane,
// Canvas 2D drawing, particles. Reads the simulation, never changes it.
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};
  var C = MP.CFG, G = MP.G, Sim = MP.Sim;

  var COL = MP.COL = {
    0: { main: '#57b8ff', rgb: '87,184,255', deep: '#173f73' },
    1: { main: '#ff5a6e', rgb: '255,90,110', deep: '#6e1626' },
    n: { main: '#ffe6a3', rgb: '255,230,163', deep: '#6e5a2a' }
  };
  function col(owner) { return owner === 0 ? COL[0] : owner === 1 ? COL[1] : COL.n; }
  MP.colOf = col;

  // Camera presets. 'fp' is the GDD's first-person view; 'high' and 'top' test the
  // "perspective hides geometry" risk (GDD §14) with the same rules.
  // fitY: the arena row whose width is fitted to the screen (rows nearer than it may overflow the sides).
  var CAMS = MP.CAMS = {
    fp:   { eye: [4.5, -1.2, 10.5], at: [4.5, 6.6, 0], fitY: 0.9, mage: 2.4, label: 'First-person' },
    high: { eye: [4.5, 1.5, 17],    at: [4.5, 7.6, 0], fitY: 0, mage: 1.6, label: 'High' },
    top:  { eye: [4.5, 7.3, 42],    at: [4.5, 8.0, 0], fitY: 0, mage: 1.2, label: 'Top-down' }
  };

  function norm3(x, y, z) { var l = Math.sqrt(x * x + y * y + z * z) || 1; return [x / l, y / l, z / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  function View(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 360; this.h = 800; this.dpr = 1;
    this.top = 60; this.bottom = 140;
    this.camName = 'fp';
    this.parts = [];
    this.trails = {};
    this.cflash = {};
    this.shake = 0;
    this.hurt = 0;
    this.cryFlash = [0, 0];
    this.time = 0;
    this.handTip = null;
    this.setCam('fp');
  }
  MP.View = View;

  View.prototype.resize = function (w, h, dpr, top, bottom) {
    this.w = w; this.h = h; this.dpr = dpr;
    if (top != null) this.top = top;
    if (bottom != null) this.bottom = bottom;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.setCam(this.camName);
  };

  View.prototype.setCam = function (name) {
    var c = CAMS[name] || CAMS.fp;
    this.camName = CAMS[name] ? name : 'fp';
    var e = c.eye, a = c.at;
    var f = norm3(a[0] - e[0], a[1] - e[1], a[2] - e[2]);
    var r = cross(f, [0, 0, 1]); r = norm3(r[0], r[1], r[2]);
    var u = cross(r, f);
    this.E = e; this.F = f; this.R = r; this.U = u;
    this.fitY = c.fitY || 0; this.mageScale = c.mage || 1;
    this.fit();
  };

  View.prototype.raw = function (x, y, z) {
    var E = this.E, R = this.R, U = this.U, F = this.F;
    var d0 = x - E[0], d1 = y - E[1], d2 = z - E[2];
    return { x: d0 * R[0] + d1 * R[1] + d2 * R[2], y: d0 * U[0] + d1 * U[1] + d2 * U[2], z: d0 * F[0] + d1 * F[1] + d2 * F[2] };
  };

  // Fit the arena between the HUD bars, anchored to the bottom (near side) of the play area.
  View.prototype.fit = function () {
    var A = C.arena, fy = this.fitY, pts = [
      [0, fy, 0], [A.w, fy, 0], [0, A.l, 0], [A.w, A.l, 0], [A.w / 2, 0, 0],
      [A.w / 2, A.l - C.crystal.inset, 2.3]
    ];
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var c = this.raw(pts[i][0], pts[i][1], pts[i][2]), ax = c.x / c.z, ay = c.y / c.z;
      minX = Math.min(minX, ax); maxX = Math.max(maxX, ax); minY = Math.min(minY, ay); maxY = Math.max(maxY, ay);
    }
    var availW = this.w - 14, availH = Math.max(80, this.h - this.top - this.bottom - 10);
    this.foc = Math.min(availW / (maxX - minX), availH / (maxY - minY));
    this.ox = this.w / 2 - this.foc * (minX + maxX) / 2;
    this.oy = this.h - this.bottom - 4 + this.foc * minY;
  };

  View.prototype.P = function (x, y, z) {
    var c = this.raw(x, y, z || 0), iz = 1 / Math.max(c.z, 0.05);
    return { x: this.ox + this.foc * c.x * iz, y: this.oy - this.foc * c.y * iz, s: this.foc * iz, d: c.z };
  };

  // Screen point -> arena plane (z = 0). The touch ray (GDD §3).
  View.prototype.unproject = function (sx, sy) {
    var ax = (sx - this.ox) / this.foc, ay = (this.oy - sy) / this.foc;
    var F = this.F, R = this.R, U = this.U, E = this.E;
    var dx = F[0] + R[0] * ax + U[0] * ay, dy = F[1] + R[1] * ax + U[1] * ay, dz = F[2] + R[2] * ax + U[2] * ay;
    if (dz > -1e-6) return null;
    var t = -E[2] / dz;
    return { x: E[0] + dx * t, y: E[1] + dy * t };
  };

  // ---------- events -> effects ----------

  View.prototype.consume = function (s, events) {
    var oh = C.orb.height;
    for (var i = 0; i < events.length; i++) {
      var e = events[i], c = col(e.owner);
      switch (e.type) {
        case 'bounce': this.burst(e.x, e.y, oh, c.rgb, 10, 2.2); this.cflash[e.cid] = 1; break;
        case 'wall': this.burst(e.x, e.y, oh, '200,200,230', 4, 1.2); break;
        case 'capture': this.burst(e.x, e.y, oh, c.rgb, 14, 1.4); this.cflash[e.cid] = 1; break;
        case 'release': this.burst(e.x, e.y, oh, c.rgb, 18, 3.0); break;
        case 'spawn': this.burst(e.x, e.y, oh, COL.n.rgb, 12, 1.6); break;
        case 'fade': this.burst(e.x, e.y, oh, '180,180,200', 8, 0.8); break;
        case 'hit':
          var cr = s.players[e.side].crystal;
          this.burst(cr.x, cr.y, 1.0, col(e.side).rgb, 40, 4.0);
          this.burst(cr.x, cr.y, 1.0, '255,255,255', 16, 2.5);
          this.cryFlash[e.side] = 1;
          this.shake = Math.max(this.shake, e.side === 0 ? 10 : 5);
          if (e.side === 0) this.hurt = 1;
          break;
        case 'place': this.materialize(s, e.cid); break;
      }
    }
  };

  View.prototype.burst = function (x, y, z, rgb, n, sp) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = sp * (0.3 + Math.random() * 0.7);
      this.parts.push({ x: x, y: y, z: z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: (Math.random() - 0.3) * sp,
                        life: 0.35 + Math.random() * 0.4, age: 0, rgb: rgb, size: 0.05 + Math.random() * 0.05 });
    }
    if (this.parts.length > 700) this.parts.splice(0, this.parts.length - 700);
  };

  View.prototype.materialize = function (s, cid) {
    var c = null;
    for (var i = 0; i < s.constructs.length; i++) if (s.constructs[i].id === cid) c = s.constructs[i];
    if (!c) return;
    var rgb = col(c.owner).rgb;
    if (c.type === 'line') {
      for (var j = 0; j + 1 < c.pts.length; j++) {
        var a = c.pts[j], b = c.pts[j + 1], n = Math.ceil(G.dist(a.x, a.y, b.x, b.y) * 4);
        for (var k = 0; k <= n; k++) {
          var t = k / Math.max(1, n);
          this.parts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0.05, vx: 0, vy: 0, vz: 0.8 + Math.random(),
                            life: 0.5, age: 0, rgb: rgb, size: 0.05 });
        }
      }
    } else {
      for (var q = 0; q < 28; q++) {
        var ang = q / 28 * Math.PI * 2;
        this.parts.push({ x: c.x + Math.cos(ang) * c.r, y: c.y + Math.sin(ang) * c.r, z: 0.05, vx: 0, vy: 0, vz: 1 + Math.random(),
                          life: 0.55, age: 0, rgb: rgb, size: 0.06 });
      }
    }
    this.cflash[cid] = 1;
  };

  View.prototype.tick = function (dt, s) {
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.hurt = Math.max(0, this.hurt - dt * 1.6);
    this.cryFlash[0] = Math.max(0, this.cryFlash[0] - dt * 2.5);
    this.cryFlash[1] = Math.max(0, this.cryFlash[1] - dt * 2.5);
    for (var k in this.cflash) { this.cflash[k] -= dt * 4; if (this.cflash[k] <= 0) delete this.cflash[k]; }
    var w = 0;
    for (var i = 0; i < this.parts.length; i++) {
      var p = this.parts[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt); p.vz -= 3 * dt;
      p.vx *= 0.96; p.vy *= 0.96;
      this.parts[w++] = p;
    }
    this.parts.length = w;
    // orb trails
    var alive = {};
    for (i = 0; i < s.orbs.length; i++) {
      var o = s.orbs[i], tr = this.trails[o.id] || (this.trails[o.id] = []);
      alive[o.id] = 1;
      var last = tr[tr.length - 1];
      if (!last || G.dist(last.x, last.y, o.x, o.y) > 0.06) { tr.push({ x: o.x, y: o.y }); if (tr.length > 18) tr.shift(); }
    }
    for (k in this.trails) if (!alive[k]) delete this.trails[k];
  };

  // ---------- drawing ----------

  View.prototype.path = function (pts3, close) {
    var ctx = this.ctx;
    ctx.beginPath();
    for (var i = 0; i < pts3.length; i++) {
      var p = this.P(pts3[i][0], pts3[i][1], pts3[i][2]);
      if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
    }
    if (close) ctx.closePath();
  };

  View.prototype.ring = function (x, y, r, z, n) {
    var pts = [];
    n = n || 40;
    for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]); }
    return pts;
  };

  View.prototype.arc = function (x, y, r, z, a0, a1, n) {
    var pts = [];
    n = n || 24;
    for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]); }
    return pts;
  };

  View.prototype.alphaOf = function (c) {
    var a = Math.min(1, c.age / 0.15);
    var left = c.life - c.age;
    if (left < 2) a *= 0.35 + 0.65 * left / 2;
    if (left < 1 && Math.floor(this.time * 10) % 2) a *= 0.7;
    if (c.dying) a *= Math.max(0, 1 - c.dieT / 0.35);
    return a;
  };

  // ui: { stroke, preview, threat: [bool,bool], botStrokes: [..], pointer }
  View.prototype.render = function (m, ui) {
    var ctx = this.ctx, s = m.sim, A = C.arena;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // background
    var bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, '#120d26'); bg.addColorStop(0.45, '#0b0a18'); bg.addColorStop(1, '#05050b');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, this.w, this.h);
    this.stars();

    ctx.save();
    if (this.shake > 0) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

    this.drawFloor(s, ui);
    this.drawWall([[0, A.l], [A.w, A.l]], 0.55);
    if (s.mode !== 'sandbox') this.drawMage(m, ui);
    this.drawWall([[0, 0], [0, A.l]], 0.5);
    this.drawWall([[A.w, 0], [A.w, A.l]], 0.5);
    this.drawGenerator(s);
    this.drawDecals(s, ui);

    // depth-sorted 3D objects
    var items = [], i, c, o;
    for (i = 0; i < s.constructs.length; i++) {
      c = s.constructs[i];
      if (c.type === 'line') {
        for (var j = 0; j + 1 < c.pts.length; j++) {
          var a = c.pts[j], b = c.pts[j + 1];
          items.push({ d: this.raw((a.x + b.x) / 2, (a.y + b.y) / 2, 0.2).z, k: 'seg', c: c, a: a, b: b });
        }
      } else items.push({ d: this.raw(c.x, c.y + c.r, 0.2).z, k: 'circle', c: c });
    }
    for (i = 0; i < s.orbs.length; i++) { o = s.orbs[i]; items.push({ d: this.raw(o.x, o.y, C.orb.height).z, k: 'orb', o: o }); }
    if (s.mode !== 'sandbox') for (i = 0; i < 2; i++) { var cr = s.players[i].crystal; items.push({ d: this.raw(cr.x, cr.y, 1).z, k: 'crystal', side: i }); }
    items.sort(function (p, q) { return q.d - p.d; });
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.k === 'seg') this.drawSeg(it.c, it.a, it.b);
      else if (it.k === 'circle') this.drawCircleTop(it.c);
      else if (it.k === 'orb') this.drawOrb(it.o);
      else this.drawCrystal(s, it.side, ui);
    }
    this.drawParticles();
    this.drawWall([[0, 0], [A.w, 0]], 0.35);
    ctx.restore();

    this.drawHands(ui);
    this.drawStrokeLabel(s, ui);
    if (this.hurt > 0) {
      var g = ctx.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.25, this.w / 2, this.h / 2, this.h * 0.75);
      g.addColorStop(0, 'rgba(255,40,60,0)'); g.addColorStop(1, 'rgba(255,40,60,' + (0.45 * this.hurt).toFixed(3) + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
    }
  };

  View.prototype.stars = function () {
    var ctx = this.ctx;
    if (!this.starList) {
      this.starList = [];
      var r = G.rng(7);
      for (var i = 0; i < 70; i++) this.starList.push({ x: r(), y: r() * 0.5, a: 0.2 + r() * 0.5, p: r() * 6 });
    }
    for (var j = 0; j < this.starList.length; j++) {
      var st = this.starList[j], a = st.a * (0.7 + 0.3 * Math.sin(this.time * 1.3 + st.p));
      ctx.fillStyle = 'rgba(200,190,255,' + a.toFixed(3) + ')';
      ctx.fillRect(st.x * this.w, st.y * this.h, 1.4, 1.4);
    }
  };

  View.prototype.drawFloor = function (s, ui) {
    var ctx = this.ctx, A = C.arena, mid = A.l / 2, n = A.neutral;
    this.path([[0, 0, 0], [A.w, 0, 0], [A.w, A.l, 0], [0, A.l, 0]], true);
    var p0 = this.P(A.w / 2, 0, 0), p1 = this.P(A.w / 2, A.l, 0);
    var g = ctx.createLinearGradient(0, p0.y, 0, p1.y);
    g.addColorStop(0, '#17203a'); g.addColorStop(0.5, '#141327'); g.addColorStop(1, '#2a1522');
    ctx.fillStyle = g; ctx.fill();

    if (s.mode !== 'sandbox') {
      var drawing = ui && ui.stroke;
      this.path([[0, 0, 0], [A.w, 0, 0], [A.w, mid - n, 0], [0, mid - n, 0]], true);
      ctx.fillStyle = 'rgba(87,184,255,' + (drawing ? 0.13 : 0.06) + ')'; ctx.fill();
      this.path([[0, mid + n, 0], [A.w, mid + n, 0], [A.w, A.l, 0], [0, A.l, 0]], true);
      ctx.fillStyle = 'rgba(255,90,110,0.05)'; ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(87,184,255,0.45)';
      this.path([[0, mid - n, 0], [A.w, mid - n, 0]]); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,90,110,0.4)';
      this.path([[0, mid + n, 0], [A.w, mid + n, 0]]); ctx.stroke();
    }
    // rune grid
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(160,150,255,0.07)';
    for (var x = 1; x < A.w; x++) { this.path([[x, 0, 0], [x, A.l, 0]]); ctx.stroke(); }
    for (var y = 1; y < A.l; y++) { this.path([[0, y, 0], [A.w, y, 0]]); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(200,190,255,0.16)';
    this.path([[0, mid, 0], [A.w, mid, 0]]); ctx.stroke();
  };

  View.prototype.drawWall = function (ends, h) {
    var ctx = this.ctx, a = ends[0], b = ends[1];
    this.path([[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], h], [a[0], a[1], h]], true);
    ctx.fillStyle = 'rgba(120,110,200,0.10)'; ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(170,160,255,0.45)';
    this.path([[a[0], a[1], h], [b[0], b[1], h]]); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(170,160,255,0.2)';
    this.path([[a[0], a[1], 0], [b[0], b[1], 0]]); ctx.stroke();
  };

  View.prototype.drawGenerator = function (s) {
    var ctx = this.ctx, g = s.gen, r = C.gen.r, t = this.time;
    this.path(this.ring(g.x, g.y, r, 0.01, 36), true);
    ctx.fillStyle = 'rgba(255,230,163,0.07)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,230,163,0.5)'; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,230,163,0.35)';
    for (var i = 0; i < 6; i++) {
      var a = t * 0.8 + i * Math.PI / 3;
      this.path([[g.x + Math.cos(a) * r * 0.55, g.y + Math.sin(a) * r * 0.55, 0.01], [g.x + Math.cos(a) * r * 0.9, g.y + Math.sin(a) * r * 0.9, 0.01]]);
      ctx.stroke();
    }
    if (!g.enabled) return;
    // countdown arc + telegraphed direction of the next emission
    var frac = g.period > 0 ? 1 - Math.max(0, g.timer) / g.period : 1;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,240,200,0.85)';
    this.path(this.arc(g.x, g.y, r + 0.08, 0.01, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2, 30)); ctx.stroke();
    var L0 = r + 0.15, L1 = r + 0.95 + 0.25 * frac, ang = Math.atan2(g.dy, g.dx);
    var tip = [g.x + g.dx * L1, g.y + g.dy * L1, 0.02];
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,230,163,' + (0.35 + 0.55 * frac).toFixed(3) + ')';
    this.path([[g.x + g.dx * L0, g.y + g.dy * L0, 0.02], tip]); ctx.stroke();
    this.path([[tip[0] + Math.cos(ang + 2.6) * 0.35, tip[1] + Math.sin(ang + 2.6) * 0.35, 0.02], tip,
               [tip[0] + Math.cos(ang - 2.6) * 0.35, tip[1] + Math.sin(ang - 2.6) * 0.35, 0.02]]);
    ctx.stroke();
  };

  View.prototype.drawDecals = function (s, ui) {
    var ctx = this.ctx, i, o, c, oh = C.orb.height;
    // crystal threat warning rings
    if (s.mode !== 'sandbox' && ui && ui.threat) {
      for (i = 0; i < 2; i++) {
        if (!ui.threat[i]) continue;
        var cr = s.players[i].crystal, pulse = 0.5 + 0.5 * Math.sin(this.time * 14);
        this.path(this.ring(cr.x, cr.y, C.crystal.r + 0.35 + 0.1 * pulse, 0.01, 36), true);
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,80,80,' + (0.35 + 0.5 * pulse).toFixed(3) + ')'; ctx.stroke();
      }
    }
    // orb shadows
    for (i = 0; i < s.orbs.length; i++) {
      o = s.orbs[i];
      this.path(this.ring(o.x, o.y, o.r * 0.9, 0, 14), true);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
    }
    // line floor glow + circle floor rings
    for (i = 0; i < s.constructs.length; i++) {
      c = s.constructs[i];
      var a = this.alphaOf(c), cc = col(c.owner);
      if (c.type === 'line') {
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(' + cc.rgb + ',' + (0.16 * a).toFixed(3) + ')';
        this.path(c.pts.map(function (p) { return [p.x, p.y, 0.01]; })); ctx.stroke();
      } else {
        this.path(this.ring(c.x, c.y, c.r, 0.01, 40), true);
        ctx.fillStyle = 'rgba(' + cc.rgb + ',' + (0.08 * a).toFixed(3) + ')'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(' + cc.rgb + ',' + (0.75 * a).toFixed(3) + ')'; ctx.stroke();
        this.drawExitArrow(c.x, c.y, c.r, c.ex, c.ey, cc.rgb, a);
        if (c.holding) {
          var f = Math.min(1, c.holdT / C.circle.hold);
          ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,' + (0.85 * a).toFixed(3) + ')';
          this.path(this.arc(c.x, c.y, c.r - 0.12, 0.02, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2, 32)); ctx.stroke();
        }
      }
    }
    // predicted paths (player preview)
    if (ui && ui.preview) {
      ctx.setLineDash([7, 6]);
      for (i = 0; i < ui.preview.length; i++) {
        var pv = ui.preview[i];
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        this.path(pv.pts.map(function (p) { return [p.x, p.y, oh]; })); ctx.stroke();
        if (pv.hitSide != null) {
          var tc = s.players[pv.hitSide].crystal;
          ctx.setLineDash([]);
          ctx.lineWidth = 3; ctx.strokeStyle = pv.hitSide === 1 ? 'rgba(120,255,160,0.9)' : 'rgba(255,90,90,0.9)';
          this.path(this.ring(tc.x, tc.y, C.crystal.r + 0.25, 0.02, 30), true); ctx.stroke();
          ctx.setLineDash([7, 6]);
        }
      }
      ctx.setLineDash([]);
    }
    // orb trails
    for (i = 0; i < s.orbs.length; i++) {
      o = s.orbs[i];
      var tr = this.trails[o.id];
      if (!tr || tr.length < 2) continue;
      var rgb = col(o.owner).rgb;
      for (var k = 1; k < tr.length; k++) {
        var p0 = this.P(tr[k - 1].x, tr[k - 1].y, oh), p1 = this.P(tr[k].x, tr[k].y, oh), f2 = k / tr.length;
        ctx.lineWidth = Math.max(1, o.r * p1.s * 1.2 * f2);
        ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.35 * f2).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      }
    }
    // the player's live stroke and the shape it resolves to
    if (ui && ui.stroke) this.drawStroke(s, ui.stroke, 0);
    if (ui && ui.botStrokes) for (i = 0; i < ui.botStrokes.length; i++) this.drawBotStroke(ui.botStrokes[i]);
  };

  View.prototype.drawExitArrow = function (x, y, r, ex, ey, rgb, a) {
    var ctx = this.ctx, L0 = r * 0.35, L1 = r + 0.55, ang = Math.atan2(ey, ex);
    var tip = [x + ex * L1, y + ey * L1, 0.02];
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.9 * a).toFixed(3) + ')';
    this.path([[x + ex * L0, y + ey * L0, 0.02], tip]); ctx.stroke();
    this.path([[tip[0] + Math.cos(ang + 2.5) * 0.32, tip[1] + Math.sin(ang + 2.5) * 0.32, 0.02], tip,
               [tip[0] + Math.cos(ang - 2.5) * 0.32, tip[1] + Math.sin(ang - 2.5) * 0.32, 0.02]]);
    ctx.stroke();
  };

  View.prototype.drawStroke = function (s, st, owner) {
    var ctx = this.ctx, cc = col(owner), bad = !st.valid;
    var rgb = st.cancel ? '160,160,170' : bad ? '255,80,80' : cc.rgb;
    if (st.raw.length > 1) {
      ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(' + rgb + ',0.25)';
      this.path(st.raw.map(function (p) { return [p.x, p.y, 0.02]; })); ctx.stroke();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(' + rgb + ',0.8)'; ctx.stroke();
    }
    var sh = st.shape;
    if (sh && sh.type === 'line') {
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,' + (st.cancel ? 0.25 : 0.9) + ')';
      ctx.setLineDash([5, 4]);
      this.path(sh.pts.map(function (p) { return [p.x, p.y, C.line.height]; })); ctx.stroke();
      ctx.setLineDash([]);
    } else if (sh && sh.type === 'circle') {
      ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,' + (st.cancel ? 0.25 : 0.9) + ')';
      this.path(this.ring(sh.x, sh.y, sh.r, 0.03, 40), true); ctx.stroke();
      ctx.setLineDash([]);
      this.drawExitArrow(sh.x, sh.y, sh.r, sh.ex, sh.ey, rgb, st.cancel ? 0.3 : 1);
    }
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  };

  View.prototype.drawBotStroke = function (bs) {
    var ctx = this.ctx, sh = bs.shape, f = Math.min(1, bs.t / bs.dur), rgb = col(bs.side).rgb, pts;
    if (sh.type === 'line') {
      var total = G.polyLen(sh.pts), want = total * f, acc = 0;
      pts = [[sh.pts[0].x, sh.pts[0].y, 0.03]];
      for (var i = 1; i < sh.pts.length && acc < want; i++) {
        var a = sh.pts[i - 1], b = sh.pts[i], d = G.dist(a.x, a.y, b.x, b.y), k = Math.min(1, (want - acc) / Math.max(d, 1e-6));
        pts.push([a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 0.03]);
        acc += d;
      }
    } else {
      pts = this.arc(sh.x, sh.y, sh.r, 0.03, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2, 32);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(' + rgb + ',0.22)';
    this.path(pts); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(' + rgb + ',0.85)'; ctx.stroke();
    ctx.lineCap = 'butt';
    var tip = pts[pts.length - 1];
    bs.tip = tip;
    if (sh.type === 'circle' && f > 0.85) this.drawExitArrow(sh.x, sh.y, sh.r, sh.ex, sh.ey, rgb, (f - 0.85) / 0.15);
  };

  View.prototype.drawSeg = function (c, a, b) {
    var ctx = this.ctx, h = C.line.height, al = this.alphaOf(c), cc = col(c.owner), fl = this.cflash[c.id] || 0;
    this.path([[a.x, a.y, 0], [b.x, b.y, 0], [b.x, b.y, h], [a.x, a.y, h]], true);
    ctx.fillStyle = 'rgba(' + cc.rgb + ',' + ((0.22 + 0.35 * fl) * al).toFixed(3) + ')';
    ctx.fill();
    ctx.lineWidth = 2.5 + 2 * fl;
    ctx.strokeStyle = 'rgba(' + (fl > 0.05 ? '255,255,255' : cc.rgb) + ',' + (0.95 * al).toFixed(3) + ')';
    this.path([[a.x, a.y, h], [b.x, b.y, h]]); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(' + cc.rgb + ',' + (0.7 * al).toFixed(3) + ')';
    this.path([[a.x, a.y, 0], [b.x, b.y, 0]]); ctx.stroke();
  };

  View.prototype.drawCircleTop = function (c) {
    var ctx = this.ctx, al = this.alphaOf(c), cc = col(c.owner), fl = this.cflash[c.id] || 0;
    var z = 0.45 + 0.05 * Math.sin(this.time * 4 + c.id);
    this.path(this.ring(c.x, c.y, c.r, z, 40), true);
    ctx.lineWidth = 2 + 2 * fl;
    ctx.strokeStyle = 'rgba(' + cc.rgb + ',' + ((0.55 + 0.4 * fl) * al).toFixed(3) + ')';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(' + cc.rgb + ',' + (0.3 * al).toFixed(3) + ')';
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * Math.PI * 2 + this.time * (c.owner === 1 ? -0.6 : 0.6);
      var x = c.x + Math.cos(a) * c.r, y = c.y + Math.sin(a) * c.r;
      this.path([[x, y, 0.01], [x, y, z]]); ctx.stroke();
    }
  };

  View.prototype.drawOrb = function (o) {
    var ctx = this.ctx, cc = col(o.owner), p = this.P(o.x, o.y, C.orb.height), R = o.r * p.s;
    var ch = G.clamp((o.charge - C.orb.minCharge) / (1 - C.orb.minCharge), 0, 1);
    var a = 0.45 + 0.55 * ch;
    if (o.life - o.age < 2 && Math.floor(this.time * 12) % 2) a *= 0.6;
    if (o.held) a *= 0.8 + 0.2 * Math.sin(this.time * 18);
    var g = this.ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 3);
    g.addColorStop(0, 'rgba(' + cc.rgb + ',' + (0.55 * a).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(' + cc.rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, R * 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(' + cc.rgb + ',' + a.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, R * (0.7 + 0.3 * ch), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,' + (0.9 * a).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(p.x - R * 0.15, p.y - R * 0.15, R * 0.38, 0, Math.PI * 2); ctx.fill();
  };

  View.prototype.drawCrystal = function (s, side, ui) {
    var ctx = this.ctx, P = s.players[side], cr = P.crystal, cc = col(side), fl = this.cryFlash[side];
    var bob = 0.08 * Math.sin(this.time * 2 + side * 2), rot = this.time * 0.7 * (side ? -1 : 1);
    var zT = 1.75 + bob, zB = 0.35 + bob, zM = 1.0 + bob, r = 0.55;
    var top = [cr.x, cr.y, zT], bot = [cr.x, cr.y, zB], eq = [];
    for (var i = 0; i < 4; i++) { var a = rot + i * Math.PI / 2; eq.push([cr.x + Math.cos(a) * r, cr.y + Math.sin(a) * r, zM]); }
    var faces = [];
    for (i = 0; i < 4; i++) {
      var e0 = eq[i], e1 = eq[(i + 1) % 4];
      faces.push({ v: [top, e0, e1], up: true }, { v: [bot, e1, e0], up: false });
    }
    var self = this;
    faces.forEach(function (f) {
      var cx = (f.v[0][0] + f.v[1][0] + f.v[2][0]) / 3, cy = (f.v[0][1] + f.v[1][1] + f.v[2][1]) / 3, cz = (f.v[0][2] + f.v[1][2] + f.v[2][2]) / 3;
      f.d = self.raw(cx, cy, cz).z;
      f.shade = 0.55 + 0.45 * Math.cos(Math.atan2(cy - cr.y, cx - cr.x) - 1.2) * (f.up ? 1 : 0.6);
    });
    faces.sort(function (p, q) { return q.d - p.d; });
    var dmg = 1 - P.hp / C.match.crystalHp;
    for (i = 0; i < faces.length; i++) {
      var f = faces[i];
      this.path(f.v, true);
      var k = G.clamp(f.shade, 0.25, 1) * (1 - 0.35 * dmg);
      ctx.fillStyle = fl > 0.05 ? 'rgba(255,255,255,' + (0.5 + 0.5 * fl).toFixed(3) + ')' : 'rgba(' + cc.rgb + ',' + (0.35 + 0.5 * k).toFixed(3) + ')';
      ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.stroke();
    }
    // HP pips floating above
    var pt = this.P(cr.x, cr.y, zT + 0.8), sz = Math.max(3, 0.11 * pt.s);
    for (i = 0; i < C.match.crystalHp; i++) {
      var x = pt.x + (i - (C.match.crystalHp - 1) / 2) * sz * 2.4;
      ctx.beginPath(); ctx.moveTo(x, pt.y - sz); ctx.lineTo(x + sz * 0.75, pt.y); ctx.lineTo(x, pt.y + sz); ctx.lineTo(x - sz * 0.75, pt.y); ctx.closePath();
      ctx.fillStyle = i < P.hp ? cc.main : 'rgba(255,255,255,0.12)';
      ctx.fill();
    }
  };

  View.prototype.drawParticles = function () {
    var ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < this.parts.length; i++) {
      var p = this.parts[i], q = this.P(p.x, p.y, p.z), a = 1 - p.age / p.life;
      ctx.fillStyle = 'rgba(' + p.rgb + ',' + a.toFixed(3) + ')';
      var r = Math.max(1, p.size * q.s);
      ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  // The opponent: a hooded silhouette behind the far wall, hands glowing while it draws.
  View.prototype.drawMage = function (m, ui) {
    var ctx = this.ctx, A = C.arena, cc = COL[1], t = this.time;
    var base = this.P(A.w / 2, A.l + 0.6, 0);
    if (base.d <= 0.1) return;
    var s = base.s * this.mageScale, bx = base.x, by = base.y;   // screen-space figure, scaled to loom over the arena
    ctx.fillStyle = '#1c0f1f';
    ctx.beginPath();
    ctx.moveTo(bx - 0.85 * s, by); ctx.lineTo(bx - 0.55 * s, by - 1.65 * s); ctx.lineTo(bx + 0.55 * s, by - 1.65 * s); ctx.lineTo(bx + 0.85 * s, by);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,90,110,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(bx, by - 2.05 * s, 0.34 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,130,0.9)';
    ctx.fillRect(bx - 0.14 * s, by - 2.07 * s, 0.07 * s, 0.05 * s);
    ctx.fillRect(bx + 0.07 * s, by - 2.07 * s, 0.07 * s, 0.05 * s);
    var bot = m.bots && m.bots[1], drawing = bot && bot.stroke;
    for (var i = -1; i <= 1; i += 2) {
      var lift = drawing && i === 1 ? 0.25 : 0.05 * Math.sin(t * 2 + i);
      var hp = { x: bx + i * 0.8 * s, y: by - (1.2 + lift) * s };
      var R = (drawing && i === 1 ? 0.22 : 0.14) * s;
      var g = ctx.createRadialGradient(hp.x, hp.y, 0, hp.x, hp.y, R * 3);
      g.addColorStop(0, 'rgba(' + cc.rgb + ',0.9)'); g.addColorStop(1, 'rgba(' + cc.rgb + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hp.x, hp.y, R * 3, 0, Math.PI * 2); ctx.fill();
      if (drawing && i === 1 && drawing.tip) {
        var tp = this.P(drawing.tip[0], drawing.tip[1], 0.03);
        ctx.strokeStyle = 'rgba(' + cc.rgb + ',0.35)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(hp.x, hp.y); ctx.lineTo(tp.x, tp.y); ctx.stroke();
      }
    }
  };

  // The player's own hands at the bottom of the screen; a beam joins the casting hand and the stroke.
  View.prototype.drawHands = function (ui) {
    var ctx = this.ctx, w = this.w, h = this.h, t = this.time, cc = COL[0];
    var drawing = ui && ui.stroke && ui.pointer;
    var target = drawing ? ui.pointer : null;
    var restY = h - this.bottom + 14, restR = { x: w * 0.9, y: restY };
    var want = target ? { x: restR.x + (target.x - restR.x) * 0.2, y: restR.y + (target.y - restR.y) * 0.12 } : restR;
    if (!this.handTip) this.handTip = { x: want.x, y: want.y };
    this.handTip.x += (want.x - this.handTip.x) * 0.25; this.handTip.y += (want.y - this.handTip.y) * 0.25;
    var hands = [{ x: w * 0.1, y: restY + 3 * Math.sin(t * 1.7), side: -1 }, { x: this.handTip.x, y: this.handTip.y + (drawing ? 0 : 3 * Math.sin(t * 1.7 + 1)), side: 1 }];
    for (var i = 0; i < 2; i++) {
      var hd = hands[i], sc = 0.8 * Math.min(w, 420) / 360;
      ctx.save();
      ctx.translate(hd.x, hd.y);
      ctx.scale(sc * hd.side, sc);
      // sleeve
      ctx.fillStyle = '#16264a';
      ctx.beginPath(); ctx.moveTo(-30, 90); ctx.lineTo(-18, 18); ctx.lineTo(16, 14); ctx.lineTo(34, 90); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(87,184,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
      // hand
      ctx.fillStyle = '#d9b8a0';
      ctx.beginPath(); ctx.ellipse(-1, 8, 15, 13, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-12, -14, 6, 16); ctx.fillRect(-5, -20, 6, 22); ctx.fillRect(2, -17, 6, 19); ctx.fillRect(9, -10, 5, 14);
      ctx.restore();
      var glow = (i === 1 && drawing) ? 1 : 0.35 + 0.15 * Math.sin(t * 3 + i);
      var gx = hd.x + (i === 1 ? -2 : 2) * sc, gy = hd.y - 22 * sc, R = 16 * sc * (0.7 + 0.5 * glow);
      var g = ctx.createRadialGradient(gx, gy, 0, gx, gy, R * 2);
      g.addColorStop(0, 'rgba(' + cc.rgb + ',' + (0.85 * glow).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + cc.rgb + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, R * 2, 0, Math.PI * 2); ctx.fill();
      if (i === 1 && drawing && !ui.stroke.cancel) {
        ctx.strokeStyle = 'rgba(' + cc.rgb + ',0.45)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo((gx + target.x) / 2 + 20, (gy + target.y) / 2, target.x, target.y); ctx.stroke();
      }
    }
  };

  View.prototype.drawStrokeLabel = function (s, ui) {
    if (!ui || !ui.stroke || !ui.pointer || !ui.label) return;
    var ctx = this.ctx, x = G.clamp(ui.pointer.x, 70, this.w - 70), y = Math.max(this.top + 18, ui.pointer.y - 64);
    ctx.font = '600 14px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var txt = ui.label.text, wdt = ctx.measureText(txt).width + 18;
    ctx.fillStyle = 'rgba(8,8,20,0.78)';
    ctx.beginPath(); ctx.rect(x - wdt / 2, y - 13, wdt, 26); ctx.fill();
    ctx.strokeStyle = ui.label.color; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = ui.label.color;
    ctx.fillText(txt, x, y + 1);
  };
})();
