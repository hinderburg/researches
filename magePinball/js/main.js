// Game shell: DrawInput (touch -> plane ray), HUD, menus, loop. Rules live in sim.js.
(function () {
  'use strict';
  var MP = window.MP, C = MP.CFG, G = MP.G, Sim = MP.Sim, Shape = MP.Shape;
  if (window.MP_BUILD) MP.BUILD = window.MP_BUILD;

  function $(id) { return document.getElementById(id); }
  var app = $('app'), cv = $('cv'), view = new MP.View(cv);
  var settings = loadSettings();
  var game = null, paused = false, stroke = null, tool = 'line', lastSummary = null;
  var ui = { stroke: null, preview: null, threat: [false, false], botStrokes: [], pointer: null, label: null };
  var acc = 0, lastT = 0, threatT = 0, demoT = 0, toastTimer = 0, hudCache = {};

  var REASON = {
    short: 'Too short', orb: 'Can’t draw over an orb', crystal: 'Too close to a crystal', gen: 'Too close to the source',
    zone: 'Outside your zone', mana: 'Not enough mana', nocircle: 'No circles in P1', over: 'Match over'
  };

  function loadSettings() {
    var d = { cam: 'fp', level: 'normal', sound: 'on', tool: 'line' };
    try {
      var j = JSON.parse(localStorage.getItem('mp.settings') || '{}');
      for (var k in j) if (k in d) d[k] = j[k];
    } catch (e) { /* private mode */ }
    var q = new URLSearchParams(location.search);
    if (MP.CAMS[q.get('cam')]) d.cam = q.get('cam');
    if (C.bots[q.get('bot')]) d.level = q.get('bot');
    return d;
  }
  function saveSettings() { try { localStorage.setItem('mp.settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  function layout() {
    var r = app.getBoundingClientRect();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var top = app.classList.contains('mode-menu') ? 20 : $('hudTop').offsetHeight;
    var bottom = app.classList.contains('mode-menu') ? 20 : $('hudBot').offsetHeight;
    view.resize(r.width, r.height, dpr, top, bottom);
  }
  window.addEventListener('resize', layout);

  function toast(msg, ms) {
    if (!msg) return;
    var t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 1500);
  }
  var touched = false;   // browsers refuse vibrate() before the first user gesture
  function vibrate(p) { if (touched && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* ignore */ } }
  window.addEventListener('pointerdown', function () { touched = true; }, true);

  // ---------- modes ----------

  function setMode(key) {
    app.classList.remove('mode-menu', 'mode-sandbox', 'mode-p1', 'mode-p2', 'drawing', 'cancelArmed');
    app.classList.add('mode-' + key);
  }

  function start(key) {
    var opts = key === 'sandbox' ? { mode: 'sandbox' } : { mode: 'duel', circles: key === 'p2', level: settings.level };
    game = { key: key, m: MP.Match.create(opts), ended: false };
    resetView();
    tool = key === 'p1' ? 'line' : settings.tool;
    setMode(key);
    ['menu', 'pause', 'end'].forEach(function (id) { $(id).classList.add('hidden'); });
    paused = false; lastT = 0; acc = 0;
    buildSlots(); updateTools(); layout();
    MP.Audio.init();
    MP.Audio.muted = settings.sound === 'off';
    if (key !== 'sandbox') toast('Guard the blue crystal · break the red one', 2200);
  }

  function startDemo() {
    game = { key: 'demo', m: MP.Match.create({ mode: 'sandbox' }), ended: false };
    game.m.sim.sandboxOrbs = 3;
    resetView();
    setMode('menu');
    paused = false;
    layout();
  }

  function resetView() {
    view.parts.length = 0; view.trails = {}; view.cflash = {}; view.hurt = 0; view.shake = 0;
    stroke = null; hudCache = {};
    ui.threat = [false, false];
    view.setCam(settings.cam);
  }

  function demoTick(dt) {
    var s = game.m.sim;
    demoT -= dt;
    if (demoT > 0 || Sim.active(s, 0) >= 4) return;
    demoT = 1.6;
    var r = s.rand, x = 1 + r() * 7, y = 1.5 + r() * 13, a = r() * Math.PI;
    var shape = { type: 'line', pts: [{ x: x, y: y }, { x: G.clamp(x + Math.cos(a) * 2.6, 0.3, 8.7), y: G.clamp(y + Math.sin(a) * 2.6, 0.3, 15.7) }] };
    shape.len = G.polyLen(shape.pts);
    if (Sim.validate(s, 0, shape).ok) Sim.place(s, 0, shape);
  }

  function showMenu() {
    stroke = null;
    $('pause').classList.add('hidden'); $('end').classList.add('hidden');
    $('menu').classList.remove('hidden');
    startDemo();
  }

  function pause(on) {
    if (!game || game.key === 'demo' || game.m.sim.over) return;
    paused = on;
    if (on) { stroke = null; app.classList.remove('drawing', 'cancelArmed'); }
    $('pause').classList.toggle('hidden', !on);
    lastT = 0;
  }

  // ---------- HUD ----------

  function buildSlots() {
    var el = $('slots'), n = Sim.limit(game.m.sim);
    el.innerHTML = '';
    for (var i = 0; i < n; i++) { var d = document.createElement('div'); d.className = 'slot'; el.appendChild(d); }
  }

  function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
  function setHtml(el, key, v) { if (hudCache[key] !== v) { hudCache[key] = v; el.innerHTML = v; } }

  function hud() {
    if (!game || game.key === 'demo') return;
    var s = game.m.sim, P = s.players[0];
    if (s.mode !== 'sandbox') {
      var rem = Math.max(0, Math.ceil(C.match.duration - s.t));
      setText('timer', Math.floor(rem / 60) + ':' + ('0' + rem % 60).slice(-2));
      setText('hpBlue', '◆'.repeat(P.hp) + '◇'.repeat(C.match.crystalHp - P.hp));
      var R = s.players[1];
      setText('hpRed', '◆'.repeat(R.hp) + '◇'.repeat(C.match.crystalHp - R.hp));
      $('manaFill').style.width = (P.mana / C.mana.max * 100).toFixed(1) + '%';
      setText('manaNum', String(Math.floor(P.mana + 1e-9)));
      var mc = $('manaCost'), cost = ui.stroke && !ui.stroke.cancel ? ui.stroke.cost : 0;
      if (cost > 0) {
        var bad = cost > P.mana + 1e-9, left = bad ? 0 : (P.mana - cost) / C.mana.max * 100;
        mc.style.display = 'block';
        mc.style.left = left.toFixed(1) + '%';
        mc.style.width = (Math.min(cost, bad ? C.mana.max : cost) / C.mana.max * 100).toFixed(1) + '%';
        mc.classList.toggle('bad', bad);
      } else mc.style.display = 'none';
    } else {
      setText('orbCount', s.sandboxOrbs + (s.sandboxOrbs === 1 ? ' orb' : ' orbs'));
    }
    var mine = s.constructs.filter(function (c) { return c.owner === 0 && !c.dying; })
      .sort(function (a, b) { return (a.life - a.age) - (b.life - b.age); });
    var slots = $('slots').children;
    for (var i = 0; i < slots.length; i++) {
      var c = mine[i], html = c ? '<b>' + (c.type === 'line' ? '／' : '◯') + '</b>' + Math.ceil(c.life - c.age) + 's' : '';
      setHtml(slots[i], 'slot' + i, html);
      slots[i].classList.toggle('on', !!c);
    }
  }

  function updateTools() {
    var bs = document.querySelectorAll('.tool');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('active', bs[i].getAttribute('data-tool') === tool);
  }

  function syncSegs() {
    var segs = document.querySelectorAll('.seg');
    for (var i = 0; i < segs.length; i++) {
      var opt = segs[i].getAttribute('data-opt'), bs = segs[i].querySelectorAll('button');
      for (var j = 0; j < bs.length; j++) bs[j].classList.toggle('active', bs[j].getAttribute('data-v') === settings[opt]);
    }
  }

  // ---------- drawing input ----------

  function canvasPt(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function inCancel(pt) { return pt.y > view.h - view.bottom; }

  function lengthCap(s) {
    if (s.mode === 'sandbox') return 60;
    return 2 * Math.floor(s.players[0].mana + 1e-9);
  }

  function playable() { return game && game.key !== 'demo' && !paused && !game.m.sim.over; }

  cv.addEventListener('pointerdown', function (e) {
    MP.Audio.init();
    if (!playable() || stroke) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var pt = canvasPt(e);
    if (inCancel(pt)) return;
    var w = view.unproject(pt.x, pt.y), s = game.m.sim;
    if (!w) return;
    if (!Sim.inZone(Sim.zone(s, 0), w.x, w.y)) {
      if (s.mode !== 'sandbox' && w.y > 0 && w.y < C.arena.l) toast('Draw on your blue half');
      return;
    }
    if (tool !== 'circle' && s.mode !== 'sandbox' && s.players[0].mana < 1) { toast('Not enough mana'); return; }
    e.preventDefault();
    stroke = { id: e.pointerId, raw: [{ x: w.x, y: w.y }], len: 0, pt: pt, cancel: false, tool: tool, dirty: true, calcT: 0 };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    app.classList.add('drawing');
  });

  window.addEventListener('pointermove', function (e) {
    if (!stroke || e.pointerId !== stroke.id || !game) return;
    var pt = canvasPt(e), s = game.m.sim;
    stroke.pt = pt;
    var wasCancel = stroke.cancel;
    stroke.cancel = inCancel(pt);
    if (wasCancel !== stroke.cancel) { app.classList.toggle('cancelArmed', stroke.cancel); stroke.dirty = true; }
    if (stroke.cancel) return;
    var w = view.unproject(pt.x, pt.y);
    if (!w) return;
    var c = stroke.tool === 'circle' ? w : Sim.clampToZone(Sim.zone(s, 0), w.x, w.y);
    var last = stroke.raw[stroke.raw.length - 1], d = G.dist(last.x, last.y, c.x, c.y);
    if (d < 0.06) return;
    if (stroke.tool !== 'circle') {
      var cap = lengthCap(s);
      if (stroke.len + d > cap) {
        var k = (cap - stroke.len) / d;
        if (k > 0.05) { stroke.raw.push({ x: last.x + (c.x - last.x) * k, y: last.y + (c.y - last.y) * k }); stroke.len = cap; stroke.dirty = true; }
        stroke.capped = true;
        return;
      }
    }
    stroke.raw.push(c); stroke.len += d; stroke.dirty = true;
  });

  function endStroke(e, cancelled) {
    if (!stroke || e.pointerId !== stroke.id) return;
    var st = stroke;
    stroke = null;
    app.classList.remove('drawing', 'cancelArmed');
    if (!playable()) return;
    var s = game.m.sim;
    if (cancelled || st.cancel) { s.players[0].stats.cancels++; toast('Cancelled — no mana spent'); return; }
    if (st.tool !== 'circle' && st.len < 0.15) return;          // a tap is not a gesture
    var shape = Shape.resolve(s, 0, st.raw, st.tool);
    var res = Sim.place(s, 0, shape);
    if (res.ok) vibrate(12);
    else {
      toast(res.reason === 'slots' ? 'All ' + Sim.limit(s) + ' slots busy — next frees in ' + res.freeIn.toFixed(1) + ' s' : (REASON[res.reason] || 'Invalid shape'));
      MP.Audio.play('invalid'); vibrate([15, 40, 15]);
    }
  }
  window.addEventListener('pointerup', function (e) { endStroke(e, false); });
  window.addEventListener('pointercancel', function (e) { endStroke(e, true); });

  // Shape, validity, cost and predicted paths for the stroke in progress.
  function updateStroke(now) {
    if (!stroke) { ui.stroke = null; ui.preview = null; ui.label = null; ui.pointer = null; return; }
    var s = game.m.sim;
    if (stroke.dirty || now - stroke.calcT > 120) {
      stroke.dirty = false; stroke.calcT = now;
      var tiny = stroke.tool !== 'circle' && stroke.len < 0.15;
      var shape = tiny ? null : Shape.resolve(s, 0, stroke.raw, stroke.tool);
      var v = shape ? Sim.validate(s, 0, shape) : { ok: false, reason: 'short' };
      stroke.shape = shape && shape.type !== 'invalid' ? shape : null;
      stroke.v = v;
      stroke.preview = stroke.shape && (v.ok || v.reason === 'slots' || v.reason === 'mana') ? previewPaths(s, stroke.shape) : null;
      stroke.label = labelFor(s, shape, v, tiny);
    }
    ui.stroke = { raw: stroke.raw, shape: stroke.shape, valid: stroke.v.ok, cancel: stroke.cancel, cost: stroke.v.cost || 0 };
    ui.preview = stroke.cancel ? null : stroke.preview;
    ui.label = stroke.cancel ? { text: 'Release to cancel', color: '#d0d0da' } : stroke.label;
    ui.pointer = stroke.pt;
  }

  function labelFor(s, shape, v, tiny) {
    if (tiny) return { text: 'Drag to draw', color: '#d0d0da' };
    if (!shape || shape.type === 'invalid') return { text: REASON[shape ? shape.reason : 'short'] || 'Invalid', color: '#ff7b86' };
    var name = shape.type === 'circle' ? (shape.aimed ? 'CIRCLE · aimed' : 'CIRCLE') : (shape.pts.length > 2 ? 'BENT LINE' : 'LINE');
    var cost = s.mode === 'sandbox' ? '' : ' · ' + v.cost + ' mana';
    if (v.ok) return { text: name + cost, color: '#a9e2ff' };
    var why = v.reason === 'slots' ? 'slots full, ' + v.freeIn.toFixed(1) + ' s' : (REASON[v.reason] || 'invalid');
    return { text: name + ' — ' + why, color: '#ff7b86' };
  }

  // The 1–2 nearest interactions of existing orbs with the shape being drawn (GDD §10).
  function previewPaths(s, shape) {
    var horizon = 3.2 + (shape.type === 'circle' ? C.circle.hold : 0);
    var res = Sim.predict(s, horizon, { owner: 0, shape: shape });
    var firsts = [], seen = {}, i, j, e;
    for (i = 0; i < res.events.length; i++) {
      e = res.events[i];
      if (e.cid === res.cid && (e.type === 'bounce' || e.type === 'capture') && !seen[e.oid]) { seen[e.oid] = 1; firsts.push(e); }
    }
    firsts.sort(function (a, b) { return a.t - b.t; });
    var out = [];
    for (i = 0; i < firsts.length && out.length < 2; i++) {
      var f = firsts[i], path = res.paths[f.oid];
      if (!path) continue;
      var t0 = f.t, legs = 0, tEnd = null, hitSide = null;
      if (f.type === 'capture') {
        t0 = null;
        for (j = 0; j < res.events.length; j++) { e = res.events[j]; if (e.oid === f.oid && e.type === 'release') { t0 = e.t; break; } }
        if (t0 == null) continue;
      }
      for (j = 0; j < res.events.length; j++) {
        e = res.events[j];
        if (e.oid !== f.oid || e.t <= t0 + 0.02) continue;
        if (e.type === 'hit') { tEnd = e.t; hitSide = e.side; break; }
        if (e.type === 'bounce' || e.type === 'wall' || e.type === 'capture' || e.type === 'fade') { legs++; if (legs >= 2 || e.type !== 'wall') { tEnd = e.t; break; } }
      }
      if (tEnd == null) tEnd = t0 + 2.2;
      tEnd = Math.min(tEnd, t0 + 2.6);
      var pts = [];
      for (j = 0; j < path.length; j++) if (path[j].t >= t0 - 0.02 && path[j].t <= tEnd + 0.02) pts.push(path[j]);
      if (pts.length > 1) out.push({ pts: pts, hitSide: hitSide });
    }
    return out;
  }

  function computeThreats(s) {
    if (s.mode === 'sandbox') { ui.threat = [false, false]; return; }
    var res = Sim.predict(s, 2.0);
    ui.threat = [res.hits[0].length > 0, res.hits[1].length > 0];
  }

  // ---------- end of match ----------

  function onEnd() {
    game.ended = true;
    var s = game.m.sim, sum = Sim.summary(s);
    sum.key = game.key; sum.level = settings.level; sum.cam = settings.cam; sum.version = MP.VERSION; sum.build = MP.BUILD;
    sum.date = new Date().toISOString();
    lastSummary = sum;
    try {
      var log = JSON.parse(localStorage.getItem('mp.log') || '[]');
      log.push(sum); if (log.length > 100) log.splice(0, log.length - 100);
      localStorage.setItem('mp.log', JSON.stringify(log));
    } catch (e) { /* ignore */ }
    MP.Audio.play(s.winner === 0 ? 'win' : 'lose');
    setTimeout(function () { showEnd(sum); }, 900);
  }

  function showEnd(sum) {
    var w = sum.winner, a = sum.players[0], b = sum.players[1];
    $('endTitle').textContent = w === 0 ? 'Victory' : w === 1 ? 'Defeat' : 'Draw';
    $('endReason').textContent = sum.reason === 'crystal'
      ? (w === 0 ? 'The red crystal shattered' : w === 1 ? 'Your crystal shattered' : 'Both crystals shattered')
      : 'Time · crystal HP ' + a.hp + ' : ' + b.hp;
    var rows = [
      ['Crystal HP left', a.hp, b.hp],
      ['Hits on the enemy crystal', a.hits, b.hits],
      ['Own goals', a.ownGoals, b.ownGoals],
      ['Hits from neutral orbs', a.neutralTaken, b.neutralTaken],
      ['Constructs (line / circle)', a.lines + ' / ' + a.circles, b.lines + ' / ' + b.circles],
      ['Defence · attack · prep', a.defense + ' · ' + a.attack + ' · ' + a.prep, b.defense + ' · ' + b.attack + ' · ' + b.prep],
      ['Intercepts of enemy orbs', a.intercepts, b.intercepts],
      ['Longest chain to a hit', a.longestChain, b.longestChain],
      ['Invalid gestures', a.invalid, b.invalid],
      ['Refused (mana / slots)', a.rejected, b.rejected],
      ['Cancels', a.cancels, '—'],
      ['Avg time between casts, s', a.avgGap, b.avgGap]
    ];
    var html = '<tr><th></th><th class="blue">You</th><th class="red">Bot</th></tr>';
    rows.forEach(function (r) { html += '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>'; });
    $('endStats').innerHTML = html;
    $('end').classList.remove('hidden');
  }

  // ---------- buttons ----------

  document.querySelectorAll('[data-start]').forEach(function (b) {
    b.addEventListener('click', function () { start(b.getAttribute('data-start')); });
  });
  document.querySelectorAll('.seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      var opt = b.parentNode.getAttribute('data-opt');
      settings[opt] = b.getAttribute('data-v');
      saveSettings(); syncSegs();
      if (opt === 'cam') view.setCam(settings.cam);
      if (opt === 'sound') { MP.Audio.init(); MP.Audio.muted = settings.sound === 'off'; }
    });
  });
  document.querySelectorAll('.tool').forEach(function (b) {
    b.addEventListener('click', function () {
      tool = b.getAttribute('data-tool');
      if (game && game.key !== 'p1') { settings.tool = tool; saveSettings(); }
      updateTools();
    });
  });
  $('btnPause').addEventListener('click', function () { pause(true); });
  $('btnResume').addEventListener('click', function () { pause(false); });
  $('btnRestart').addEventListener('click', function () { start(game.key); });
  $('btnMenu').addEventListener('click', showMenu);
  $('btnRematch').addEventListener('click', function () { start(game.key); });
  $('btnEndMenu').addEventListener('click', showMenu);
  $('btnCam').addEventListener('click', cycleCam);
  $('btnCopy').addEventListener('click', function () {
    if (!lastSummary) return;
    var txt = JSON.stringify(lastSummary, null, 1);
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast('Copied'); }, function () { toast('Copy failed'); });
  });
  $('orbPlus').addEventListener('click', function () { var s = game.m.sim; s.sandboxOrbs = Math.min(C.sandbox.maxOrbs, s.sandboxOrbs + 1); });
  $('orbMinus').addEventListener('click', function () {
    var s = game.m.sim;
    s.sandboxOrbs = Math.max(1, s.sandboxOrbs - 1);
    for (var i = s.sandboxOrbs; i < s.orbs.length; i++) s.orbs[i].charge = 0;
  });
  $('btnReset').addEventListener('click', function () { start('sandbox'); });

  function cycleCam() {
    var order = ['fp', 'high', 'top'], i = order.indexOf(settings.cam);
    settings.cam = order[(i + 1) % order.length];
    saveSettings(); syncSegs(); view.setCam(settings.cam);
    toast('Camera: ' + MP.CAMS[settings.cam].label);
  }

  window.addEventListener('keydown', function (e) {
    if (!game || game.key === 'demo') return;
    if (e.key === 'Escape') pause(!paused);
    else if (e.key === 'c' || e.key === 'C') cycleCam();
    else if (game.key !== 'p1' && (e.key === '1' || e.key === '2' || e.key === '3')) { tool = ['line', 'circle', 'auto'][+e.key - 1]; settings.tool = tool; saveSettings(); updateTools(); }
    else if ((e.key === 'r' || e.key === 'R') && game.key === 'sandbox') start('sandbox');
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && game && game.key !== 'demo' && !game.m.sim.over) pause(true); });

  // ---------- loop ----------

  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = lastT ? Math.min(0.1, (ts - lastT) / 1000) : 0;
    lastT = ts;
    if (!game) return;
    var s = game.m.sim;
    if (!paused) {
      if (game.key === 'demo') demoTick(dt);
      acc += dt;
      var n = 0;
      while (acc >= C.dt && n < 40) { MP.Match.update(game.m, C.dt); acc -= C.dt; n++; }
      if (n >= 40) acc = 0;
      if (s.events.length) {
        view.consume(s, s.events);
        if (game.key !== 'demo') s.events.forEach(MP.Audio.onEvent);
        if (game.key !== 'demo') s.events.forEach(function (e) { if (e.type === 'hit' && e.side === 0) vibrate(70); });
        s.events.length = 0;
      }
      threatT -= dt;
      if (threatT <= 0) { threatT = 0.2; computeThreats(s); }
      if (s.over && !game.ended) onEnd();
    }
    updateStroke(performance.now());
    ui.botStrokes = [];
    for (var i = 0; i < 2; i++) {
      var b = game.m.bots[i];
      if (b && b.stroke) { b.stroke.side = b.side; ui.botStrokes.push(b.stroke); }
    }
    view.tick(paused ? 0 : dt, s);
    view.render(game.m, ui);
    hud();
  }

  // ---------- boot ----------

  document.querySelectorAll('.ver').forEach(function (el) { el.textContent = 'v' + MP.VERSION + (MP.BUILD !== 'dev' ? '' : ' · dev'); });
  syncSegs();
  startDemo();
  var q = new URLSearchParams(location.search), qm = q.get('mode');
  if (qm === 'sandbox' || qm === 'p1' || qm === 'p2') start(qm);
  requestAnimationFrame(frame);
  MP.app = { start: start, view: view, get game() { return game; }, ui: ui };
})();
