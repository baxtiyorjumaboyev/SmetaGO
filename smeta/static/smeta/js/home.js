/* SmetaGo — bosh sahifa "Mening smetalarim" (templates/smeta/home.html).
 * Android ilova bosh ekrani (offline/src/store.js) bilan bir xil ishlaydi:
 *  - kartada: nom, "N xona · sana", pol maydoni (calc.js bilan — muharrirdagi bilan aynan bir xil);
 *  - o'chirish: karta darhol yo'qoladi, 7 soniya "Qaytarish" imkoni, keyin serverga yuboriladi;
 *  - zaxira nusxa: ilova bilan bir xil .json format — saytdagini telefonga, telefondagini saytga tiklash mumkin.
 * i18n.js, data.js, calc.js dan keyin yuklanadi. */
(function () {
  const $ = s => document.querySelector(s);
  const H = window.SMETAGO_HOME || {};
  let dash = [];
  try { dash = JSON.parse($("#dash-data").textContent) || []; } catch (e) {}
  const byId = new Map(dash.map(p => [String(p.id), p]));

  function toast(m) {
    const t = $("#toast"); if (!t) return;
    t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600);
  }

  // ---------- kartalar: pol maydoni va sana (ilovadagi formatda) ----------
  function floorOf(st) {
    try {
      window.S = normState(JSON.parse(JSON.stringify(st || {})));
      const f = (window.S.rooms || []).reduce((a, r) => a + roomCalc(r).floorA, 0); window.S = null;
      return f;
    } catch (e) { window.S = null; return null; }
  }
  const dt = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString(LANG === "ru" ? "ru-RU" : "uz-UZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
  document.querySelectorAll(".off-card[data-id]").forEach(card => {
    const p = byId.get(card.dataset.id);
    const f = p ? floorOf(p.state) : null;
    const el = card.querySelector("[data-floor]");
    if (el) { if (f == null) el.remove(); else el.textContent = `${fd(f)} ${U("m²")}`; }
    const d = card.querySelector("[data-dt]");
    if (d) { const s = dt(d.dataset.dt); if (s) d.textContent = s; }
  });
  function syncEmpty() {
    const any = [...document.querySelectorAll(".off-card")].some(c => !c.hidden);
    $(".off-empty").hidden = any;
  }

  // ---------- o'chirish + "Qaytarish" ----------
  const UNDO_MS = 7000, pending = new Map();
  const send = (f, keepalive) => fetch(f.action, { method: "POST", body: new FormData(f), credentials: "same-origin", keepalive: !!keepalive });
  function undoBar(text, fn) {
    const bar = $("#undo-bar");
    bar.querySelector("span").textContent = text; bar.hidden = false;
    bar.querySelector("button").onclick = () => { bar.hidden = true; fn(); };
    clearTimeout(undoBar.t); undoBar.t = setTimeout(() => { bar.hidden = true; }, UNDO_MS);
  }
  document.addEventListener("submit", e => {
    const f = e.target.closest("form[data-del]"); if (!f) return;
    e.preventDefault();
    const card = f.closest(".off-card"); if (!card || card.hidden) return;
    card.hidden = true; syncEmpty();
    const t = setTimeout(() => {
      pending.delete(f);
      send(f).then(r => { if (!r.ok) throw new Error(r.status); card.remove(); })
        .catch(() => { card.hidden = false; syncEmpty(); toast(tr("O'chirilmadi — qayta urinib ko'ring")); });
    }, UNDO_MS);
    pending.set(f, t);
    undoBar(tr("«{0}» o'chirildi", f.dataset.name || ""), () => { clearTimeout(t); pending.delete(f); card.hidden = false; syncEmpty(); });
  });
  // sahifadan chiqilsa — kutilayotgan o'chirishlar darhol yuboriladi
  const flush = () => { pending.forEach((t, f) => { clearTimeout(t); send(f, true); }); pending.clear(); $("#undo-bar").hidden = true; };
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

  // ---------- zaxira nusxa (ilova bilan bir xil format) ----------
  $("#export-btn").addEventListener("click", () => {
    const gone = new Set([...document.querySelectorAll(".off-card[hidden]")].map(c => c.dataset.id));
    const projects = dash.filter(p => !gone.has(String(p.id))).map(p => {
      const st = p.state && p.state.v === 1 ? p.state : { v: 1, obj: { name: p.name }, rooms: [], concrete: [], ui: { tab: "xonalar" }, __fresh: true };
      return { id: "s" + p.id, name: p.name, updated: p.updated, state: st };
    });
    const data = { app: "SmetaGo", v: 1, exported: new Date().toISOString(), projects };
    const d = new Date(), pad = x => String(x).padStart(2, "0");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `SmetaGo-zaxira-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast(tr("Fayl saqlandi"));
  });
  $("#import-btn").addEventListener("click", () => $("#import-file").click());
  $("#import-file").addEventListener("change", e => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      e.target.value = "";
      let data;
      try { data = JSON.parse(r.result); } catch (err) { data = null; }
      if (!data || data.app !== "SmetaGo" || !Array.isArray(data.projects)) { toast(tr("Fayl SmetaGo zaxira nusxasi emas")); return; }
      fetch(H.importUrl, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRFToken": H.csrf }, body: r.result })
        .then(res => res.ok ? res.json() : Promise.reject(res.status))
        .then(j => { try { sessionStorage.setItem("smetago-toast", tr("Tiklandi: {0} ta smeta", j.count)); } catch (err) {} location.reload(); })
        .catch(st => toast(st === 400 ? tr("Fayl SmetaGo zaxira nusxasi emas") : tr("Internet yo'q. Bu amal uchun aloqa kerak.")));
    };
    r.readAsText(file);
  });

  // ---------- xabarlar (nusxa olindi, tiklandi) ----------
  try { const m = sessionStorage.getItem("smetago-toast"); if (m) { sessionStorage.removeItem("smetago-toast"); toast(m); } } catch (e) {}
  const msgs = $("#msgs"); if (msgs && msgs.textContent.trim()) toast(msgs.textContent.trim());
})();
