/* Real snowfall: six-sided crystals, each one different, drawn once into small
   sprites then drifted, spun and layered by depth. Distant flakes are soft dots
   so the page stays light on phones. Ported from the Christmas page.
   Self-contained: creates its own fixed <canvas id="snow"> over the page.
   Sits at z-index 55 — above page content, below the nav (80) and any
   checkout modal/overlay (90), and never blocks clicks (pointer-events:none). */
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function start() {
    var c = document.getElementById('snow');
    if (!c) {
      c = document.createElement('canvas');
      c.id = 'snow';
      c.setAttribute('aria-hidden', 'true');
      document.body.appendChild(c);
    }
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:55;opacity:.85';

    var x = c.getContext('2d'), W, H, dpr = Math.min(2, devicePixelRatio || 1);
    function fit() {
      W = innerWidth; H = innerHeight;
      c.width = W * dpr; c.height = H * dpr;
      c.style.width = W + 'px'; c.style.height = H + 'px';
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    fit();
    addEventListener('resize', fit);
    var rnd = function (a, b) { return a + Math.random() * (b - a); };

    function crystal(size) {
      var cv = document.createElement('canvas');
      var S = Math.ceil(size * 2 * dpr);
      cv.width = cv.height = S;
      var g = cv.getContext('2d');
      g.scale(dpr, dpr);
      g.translate(size, size);
      var R = size * 0.86, style = Math.floor(Math.random() * 3), lw = Math.max(0.8, size / 22);
      var branches = [], nb = 2 + Math.floor(Math.random() * 3);
      for (var i = 0; i < nb; i++) branches.push({ at: rnd(0.28, 0.85), len: rnd(0.16, 0.42) * (1.1 - i * 0.12), ang: rnd(0.75, 1.05) });
      var plate = style === 1 ? rnd(0.18, 0.3) : 0, tips = style !== 2;
      g.strokeStyle = 'rgba(255,255,255,.95)';
      g.fillStyle = 'rgba(255,255,255,.9)';
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.shadowColor = 'rgba(220,240,255,.9)';
      g.shadowBlur = size / 5;
      for (var k = 0; k < 6; k++) {
        g.save();
        g.rotate(k * Math.PI / 3);
        g.lineWidth = lw * 1.3;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -R); g.stroke();
        g.lineWidth = lw;
        for (var bi = 0; bi < branches.length; bi++) {
          var b = branches[bi], y = -R * b.at, l = R * b.len;
          g.beginPath();
          g.moveTo(0, y); g.lineTo(-Math.sin(b.ang) * l, y - Math.cos(b.ang) * l);
          g.moveTo(0, y); g.lineTo(Math.sin(b.ang) * l, y - Math.cos(b.ang) * l);
          g.stroke();
          if (style === 2) {
            var y2 = y - Math.cos(b.ang) * l * 0.55, l2 = l * 0.35;
            g.beginPath();
            g.moveTo(-Math.sin(b.ang) * l * 0.55, y2); g.lineTo(-Math.sin(b.ang) * l * 0.55 - l2 * 0.5, y2 - l2 * 0.6);
            g.moveTo(Math.sin(b.ang) * l * 0.55, y2); g.lineTo(Math.sin(b.ang) * l * 0.55 + l2 * 0.5, y2 - l2 * 0.6);
            g.stroke();
          }
        }
        if (tips) { g.beginPath(); g.arc(0, -R, lw * 1.1, 0, 7); g.fill(); }
        g.restore();
      }
      if (plate) {
        g.lineWidth = lw; g.beginPath();
        for (var p = 0; p < 6; p++) { var a = p * Math.PI / 3; g.lineTo(Math.sin(a) * R * plate, -Math.cos(a) * R * plate); }
        g.closePath(); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1; g.stroke();
      }
      g.beginPath(); g.arc(0, 0, lw * 1.4, 0, 7); g.fill();
      return cv;
    }

    var sprites = [];
    for (var s = 0; s < 14; s++) sprites.push(crystal(rnd(10, 26)));
    var F = [], n = Math.min(130, Math.round(innerWidth / 9));
    for (var fi = 0; fi < n; fi++) {
      var z = Math.random(), near = z > 0.55;
      F.push({
        x: Math.random() * W, y: Math.random() * H, z: z, near: near,
        img: sprites[fi % sprites.length],
        sz: (near ? rnd(9, 22) * (0.6 + z * 0.7) : rnd(0.8, 2.2)) * 0.6,
        s: (0.25 + z * 0.9) * rnd(0.8, 1.2),
        d: Math.random() * 7, rot: Math.random() * 7, spin: rnd(-0.012, 0.012),
        a: near ? rnd(0.55, 0.95) : rnd(0.35, 0.7)
      });
    }
    F.sort(function (a, b) { return a.z - b.z; });

    var tick = function () {
      x.clearRect(0, 0, W, H);
      for (var i = 0; i < F.length; i++) {
        var f = F[i];
        f.y += f.s; f.d += 0.008 + f.z * 0.006; f.x += Math.sin(f.d) * (0.25 + f.z * 0.5); f.rot += f.spin;
        if (f.y > H + 30) { f.y = -30; f.x = Math.random() * W; }
        if (f.x < -30) f.x = W + 30; if (f.x > W + 30) f.x = -30;
        if (f.near) {
          x.save(); x.globalAlpha = f.a; x.translate(f.x, f.y); x.rotate(f.rot);
          x.drawImage(f.img, -f.sz, -f.sz, f.sz * 2, f.sz * 2); x.restore();
        } else {
          x.globalAlpha = f.a; x.fillStyle = '#fff';
          x.beginPath(); x.arc(f.x, f.y, f.sz, 0, 7); x.fill();
        }
      }
      x.globalAlpha = 1;
      requestAnimationFrame(tick);
    };
    tick();
  }

  if (document.body) start();
  else addEventListener('DOMContentLoaded', start);
})();
