/* SmetaGo — qishki muhit: jonli qor yog'ishi.
 *  - 3 qatlam chuqurlik: yaqindagi uchqunlar katta, tez va aniq; uzoqdagilari mayda, sekin va xira.
 *  - Shamol: doim sekin o'zgarib turadi, vaqti-vaqti bilan shamol esadi (uchqunlar birga og'adi).
 *  - Har uchqun o'zicha chayqaladi va aylanadi; yirik uchqunlarning bir qismi olti qirrali kristall.
 *  - Sichqoncha / barmoq yaqinlashsa uchqunlar chetga qochadi; sahifa aylantirilganda chuqurlik sezilib turadi.
 *  - Tugma: [data-winter-toggle] (sarlavhada ❄). Tanlov brauzerda saqlanadi: smetago-winter = on | off.
 *    Tanlanmagan bo'lsa — dekabr, yanvar, fevralda yoqiq. Sinf: <html class="winter"> (prefs.js qo'yadi).
 *  - "Harakatni kamaytirish" (prefers-reduced-motion) yoqilgan bo'lsa qor yog'maydi, faqat qishki bezak qoladi.
 *  - Sahifa ko'rinmayotganda (boshqa varaq) chizish to'xtaydi — batareya tejaladi.
 */
(function () {
  "use strict";
  var KEY = "smetago-winter", root = document.documentElement;
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)");

  function isOn() { return root.classList.contains("winter"); }
  function isDark() {
    var t = root.getAttribute("data-theme");
    if (t) return t === "dark";
    return !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  }

  // ---------- uchqun rasmlari (bir marta chiziladi, keyin faqat nusxalanadi — tez ishlaydi) ----------
  var sprites = null, spriteDark = null;
  function makeSprites() {
    var dark = isDark();
    if (sprites && spriteDark === dark) return;
    spriteDark = dark;
    // uchqun — oq; yorug' rejimda chetida ko'k yumshoq ko'k nur bor, shunda u ko'k osmonda ham, oq qorda ham aniq ko'rinadi
    var core = "255,255,255", edge = dark ? "220,235,255" : "120,172,224";
    sprites = { soft: [], crystal: [] };
    for (var i = 0; i < 3; i++) {                      // 0 — uzoq (xira), 1 — o'rta, 2 — yaqin (aniq)
      var R = 32, c = document.createElement("canvas"); c.width = c.height = R * 2;
      var g = c.getContext("2d"), gr = g.createRadialGradient(R, R, 0, R, R, R);
      var hard = dark ? [0.25, 0.45, 0.62][i] : [0.35, 0.55, 0.68][i];
      gr.addColorStop(0, "rgba(" + core + ",1)");
      gr.addColorStop(hard, "rgba(" + core + ",.95)");
      gr.addColorStop(Math.min(hard + 0.22, 0.92), "rgba(" + edge + "," + (dark ? 0.35 : 0.42) + ")");
      gr.addColorStop(1, "rgba(" + edge + ",0)");
      g.fillStyle = gr; g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.fill();
      sprites.soft.push(c);
    }
    // olti qirrali kristall (yirik uchqunlar uchun)
    var S = 48, k = document.createElement("canvas"); k.width = k.height = S * 2;
    var x = k.getContext("2d"); x.translate(S, S);
    x.lineCap = "round";
    // ikki o'tish: avval qalinroq ko'k "soya" (yorug' rejimda), ustidan oq kristall — har qanday fonda aniq
    [[dark ? 0 : 7, "rgba(70,130,195,.75)"], [4, "rgba(255,255,255,.97)"]].forEach(function (pass) {
      if (!pass[0]) return;
      x.strokeStyle = pass[1];
      for (var a = 0; a < 6; a++) {
        x.save(); x.rotate(a * Math.PI / 3);
        x.lineWidth = pass[0]; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -S * 0.86); x.stroke();
        x.lineWidth = pass[0] * 0.75;
        [[0.42, 0.24], [0.64, 0.17]].forEach(function (b) {
          x.beginPath(); x.moveTo(0, -S * b[0]); x.lineTo(-S * b[1], -S * (b[0] + b[1])); x.stroke();
          x.beginPath(); x.moveTo(0, -S * b[0]); x.lineTo(S * b[1], -S * (b[0] + b[1])); x.stroke();
        });
        x.restore();
      }
    });
    x.fillStyle = "#fff"; x.beginPath(); x.arc(0, 0, 5, 0, Math.PI * 2); x.fill();
    sprites.crystal.push(k);
  }

  // ---------- qor ----------
  var cv, ctx, W = 0, H = 0, dpr = 1, flakes = [], raf = 0, last = 0, t0 = 0;
  var wind = 0, windTarget = 0, gustUntil = 0, nextGust = 0;
  var px = -9999, py = -9999, lastScroll = window.scrollY || 0;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function flake(top) {
    var z = Math.pow(Math.random(), 1.7);              // ko'pchiligi uzoqda — haqiqiy chuqurlik hissi
    var layer = z < 0.4 ? 0 : z < 0.78 ? 1 : 2;
    var r = 0.7 + z * 3.4 + (layer === 2 ? rnd(0, 1.6) : 0);
    var crystal = layer === 2 && r > 3.4 && Math.random() < 0.38;
    return {
      x: rnd(-40, W + 40), y: top ? rnd(-H, 0) : rnd(-20, H),
      z: z, layer: layer, r: crystal ? r * 1.9 : r, crystal: crystal,
      vy: 0.32 + z * 1.15 + rnd(0, 0.25),               // tushish tezligi (px/kadr, 60 fps)
      vx: 0, push: 0,
      swayA: rnd(0.3, 1.1) * (0.4 + z), swayF: rnd(0.4, 1.3), ph: rnd(0, Math.PI * 2),
      rot: rnd(0, Math.PI * 2), vr: rnd(-0.012, 0.012),
      a: (layer === 0 ? rnd(0.5, 0.7) : layer === 1 ? rnd(0.7, 0.9) : rnd(0.88, 1)),
    };
  }
  function target() {
    var n = Math.round(W * H / (W < 700 ? 7000 : 5200));
    return Math.max(40, Math.min(n, W < 700 ? 140 : 300));
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = target();
    while (flakes.length < n) flakes.push(flake(false));
    if (flakes.length > n) flakes.length = n;
  }

  function step(now) {
    raf = requestAnimationFrame(step);
    var dt = Math.min((now - (last || now)) / 16.67, 3); last = now;
    var t = (now - t0) / 1000;

    // shamol: sekin o'zgaradigan asos + vaqti-vaqti bilan shamol esishi
    if (now > nextGust) {
      gustUntil = now + rnd(1800, 3600);
      windTarget = rnd(0.7, 1.9) * (Math.random() < 0.5 ? -1 : 1);
      nextGust = now + rnd(9000, 17000);
    }
    var base = Math.sin(t * 0.11) * 0.35 + Math.sin(t * 0.037 + 1.3) * 0.25;
    var goal = now < gustUntil ? windTarget : base;
    wind += (goal - wind) * 0.012 * dt;

    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      // sichqoncha / barmoqdan qochish
      var dx = f.x - px, dy = f.y - py, d2 = dx * dx + dy * dy, R = 110;
      if (d2 < R * R) {
        var d = Math.sqrt(d2) || 1, k = (1 - d / R) * 0.55 * (0.4 + f.z);
        f.push += (dx / d) * k * dt;
        f.y += (dy / d) * k * 0.6 * dt;
      }
      f.push *= Math.pow(0.94, dt);
      f.vx += (wind * (0.35 + f.z) - f.vx) * 0.03 * dt;
      f.x += (f.vx + f.push + Math.sin(t * f.swayF + f.ph) * f.swayA * 0.35) * dt;
      f.y += f.vy * (1 + Math.abs(wind) * 0.08) * dt;
      f.rot += (f.vr + f.vx * 0.004) * dt;

      if (f.y - f.r > H + 10 || f.x < -60 || f.x > W + 60) {
        var nf = flake(true); nf.y = rnd(-40, -8);
        if (f.x < -60) nf.x = W + rnd(0, 40); else if (f.x > W + 60) nf.x = rnd(-40, 0);
        flakes[i] = f = nf;
      }

      ctx.globalAlpha = f.a;
      if (f.crystal) {
        var s = f.r * 2;
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
        ctx.drawImage(sprites.crystal[0], -s, -s, s * 2, s * 2);
        ctx.restore();
      } else {
        var q = f.r * (f.layer === 0 ? 2.4 : 1.9);        // uzoqdagilari kattaroq yumshoq doira — fokusdan tashqari
        ctx.drawImage(sprites.soft[f.layer], f.x - q, f.y - q, q * 2, q * 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (raf || !isOn() || (reduce && reduce.matches) || document.hidden) return;
    if (!cv) {
      cv = document.createElement("canvas");
      cv.className = "snow-canvas"; cv.setAttribute("aria-hidden", "true");
      document.body.appendChild(cv);
      ctx = cv.getContext("2d");
      t0 = performance.now(); nextGust = t0 + rnd(4000, 8000);
    }
    makeSprites();
    cv.hidden = false; resize(); last = 0;
    raf = requestAnimationFrame(step);
  }
  function stop(hide) {
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (cv && hide) { cv.hidden = true; ctx.clearRect(0, 0, W, H); flakes = []; }
  }

  // ---------- tugma ----------
  function syncButtons() {
    var on = isOn();
    document.querySelectorAll("[data-winter-toggle]").forEach(function (b) {
      var l = b.getAttribute(on ? "data-l-off" : "data-l-on") || "";
      b.setAttribute("aria-pressed", on); if (l) { b.title = l; b.setAttribute("aria-label", l); }
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-winter-toggle]"); if (!b) return;
    var on = !isOn();
    root.classList.toggle("winter", on);
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (err) {}
    syncButtons();
    if (on) start(); else stop(true);
  });
  // kunduzgi / tungi rejim almashsa — uchqun rangi ham almashadi
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-theme-toggle]")) setTimeout(makeSprites, 0);
  });

  // ---------- hodisalar ----------
  addEventListener("pointermove", function (e) { px = e.clientX; py = e.clientY; }, { passive: true });
  addEventListener("pointerdown", function (e) { px = e.clientX; py = e.clientY; }, { passive: true });
  document.addEventListener("pointerleave", function () { px = py = -9999; });
  addEventListener("pointerup", function (e) { if (e.pointerType !== "mouse") px = py = -9999; }, { passive: true });
  addEventListener("scroll", function () {   // aylantirganda yaqindagi uchqunlar ko'proq siljiydi — chuqurlik
    var y = window.scrollY || 0, d = y - lastScroll; lastScroll = y;
    if (!raf || Math.abs(d) > 400) return;
    for (var i = 0; i < flakes.length; i++) flakes[i].y -= d * flakes[i].z * 0.35;
  }, { passive: true });
  var rt = 0;
  addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { if (raf) resize(); }, 150); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(false); else start(); });
  if (reduce && reduce.addEventListener) reduce.addEventListener("change", function () { if (reduce.matches) stop(true); else start(); });

  function init() { syncButtons(); start(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
