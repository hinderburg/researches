// Mage Pinball (Arcane Architect) — every tunable lives here.
// Values from GDD §11 are playtest hypotheses, not balance (see docs/DECISIONS.md).
(function () {
  'use strict';
  var MP = window.MP = window.MP || {};

  MP.VERSION = '0.1.0';
  MP.BUILD = 'dev';

  MP.CFG = {
    dt: 1 / 120,                       // fixed simulation step, s

    // World units: the arena is a 9 x 16 plane. y grows from the blue mage (y = 0) to the red one.
    arena: { w: 9, l: 16, neutral: 1.0, margin: 0.15 },

    match: { duration: 120, crystalHp: 5, damage: 1 },
    crystal: { inset: 1.5, r: 0.65 },

    // Neutral generator in the centre. Emissions alternate sides; each pair is point-symmetric.
    gen: { r: 0.55, first: 2.0, interval: 4.5, sandboxInterval: 1.2,
           angles: [28, -38, 14, -48, 40, -22] },

    // Orb: 16 / 4.0 = 4 s to cross the empty arena (GDD: 3–4 s).
    orb: { r: 0.22, speed: 4.0, life: 14, height: 0.42, maxOnField: 4,
           lossLine: 0.08, lossWall: 0.03, minCharge: 0.3 },

    mana: { max: 10, regen: 1, start: 5 },

    // Line cost = ceil(length / lenPerMana): a 4–6 unit line costs 2–3 (GDD: medium line 2–3).
    line: { life: 8, lenPerMana: 2, minLen: 0.8, maxSegs: 4, half: 0.06, height: 0.55 },

    circle: { life: 8, cost: 4, r: 1.0, rMin: 0.8, rMax: 1.3, hold: 2.5, recharge: true },

    limit: 3,                          // active constructs per mage

    sandbox: { limit: 6, lineLife: 14, circleLife: 14, orbs: 1, maxOrbs: 5 },

    bots: {
      easy:   { think: 1.3,  drawTime: 0.95, noise: 9,   defend: 0.55, attackMana: 7, circleRate: 0.15 },
      normal: { think: 0.8,  drawTime: 0.75, noise: 4.5, defend: 0.85, attackMana: 5, circleRate: 0.3 },
      hard:   { think: 0.45, drawTime: 0.55, noise: 1.5, defend: 1.0,  attackMana: 4, circleRate: 0.45 }
    }
  };
})();
