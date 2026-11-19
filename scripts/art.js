/* ============================================================
   Procedural placeholder art — khxngLX
   ------------------------------------------------------------
   Anything without a photo yet (the merch cards, for now) gets a
   generated print instead, seeded from its name so the same item
   always looks the same: an ink halftone on copy paper, like a
   photocopy of something not shot yet, with one red registration
   mark in a corner.

   Scaffolding: give the item an "img" in content.json and this is
   bypassed.
   ============================================================ */

window.KLArt = (function () {
  'use strict';

  // --- deterministic randomness -------------------------------------
  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- a small noise tile, built once and reused ---------------------
  var noiseTile = null;

  function getNoiseTile() {
    if (noiseTile) return noiseTile;

    var n = document.createElement('canvas');
    n.width = n.height = 128;
    var nx = n.getContext('2d');
    var img = nx.createImageData(128, 128);
    var d = img.data;

    for (var i = 0; i < d.length; i += 4) {
      var v = 170 + ((Math.random() * 85) | 0);
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 40; // barely there — grain, not static
    }

    nx.putImageData(img, 0, 0);
    noiseTile = n;
    return n;
  }

  /**
   * Build one print. Returns a canvas.
   * @param {string} seedStr  item name — same name, same art
   * @param {number} size     square edge in px
   */
  function make(seedStr, size) {
    size = size || 700;

    var rand = mulberry32(hashString(seedStr));
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var ctx = c.getContext('2d');

    // copy paper, a touch whiter than the page
    ctx.fillStyle = '#f2f0ed';
    ctx.fillRect(0, 0, size, size);

    // Two or three soft pools of tone, plus a drifting band, summed into
    // one darkness field. Same idea as a photo: the halftone just samples it.
    var pools = [];
    var count = 2 + Math.floor(rand() * 2);
    for (var i = 0; i < count; i++) {
      pools.push({
        x: 0.15 + rand() * 0.7,
        y: 0.15 + rand() * 0.7,
        r: 0.18 + rand() * 0.28,
        k: 0.55 + rand() * 0.45
      });
    }
    var bandAngle = (rand() - 0.5) * Math.PI;
    var bandOffset = (rand() - 0.5) * 0.6;
    var bandWidth = 0.05 + rand() * 0.08;
    var ca = Math.cos(bandAngle), sa = Math.sin(bandAngle);

    function darkness(nx, ny) {
      var d = 0;
      for (var p = 0; p < pools.length; p++) {
        var dx = nx - pools[p].x, dy = ny - pools[p].y;
        d += pools[p].k * Math.exp(-(dx * dx + dy * dy) / (2 * pools[p].r * pools[p].r));
      }
      var along = (nx - 0.5) * sa - (ny - 0.5) * ca - bandOffset;
      d += 0.5 * Math.exp(-(along * along) / (2 * bandWidth * bandWidth));
      return Math.min(0.85, d * 0.62);
    }

    // 45° dot screen: one dot per cell, area proportional to darkness
    var cell = size / 58;
    var cos45 = Math.SQRT1_2;
    var reach = size * 1.5;
    ctx.fillStyle = 'rgba(26,26,26,0.9)';
    for (var u = -reach; u < reach; u += cell) {
      for (var v = -reach; v < reach; v += cell) {
        var x = (u - v) * cos45 + size / 2;
        var y = (u + v) * cos45 + size / 2;
        if (x < -cell || y < -cell || x > size + cell || y > size + cell) continue;
        var d = darkness(x / size, y / size);
        if (d < 0.03) continue;
        var r = cell * 0.62 * Math.sqrt(d);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // the red pen: a registration mark in one corner
    var corner = Math.floor(rand() * 4);
    var mx = size * (corner % 2 ? 0.88 : 0.12);
    var my = size * (corner < 2 ? 0.12 : 0.88);
    var mr = size * 0.035;
    ctx.strokeStyle = '#b41e28';
    ctx.lineWidth = Math.max(1.5, size / 380);
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.moveTo(mx - mr * 1.7, my); ctx.lineTo(mx + mr * 1.7, my);
    ctx.moveTo(mx, my - mr * 1.7); ctx.lineTo(mx, my + mr * 1.7);
    ctx.stroke();

    // toner grain over the lot
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = ctx.createPattern(getNoiseTile(), 'repeat');
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';

    return c;
  }

  return { make: make };
})();
