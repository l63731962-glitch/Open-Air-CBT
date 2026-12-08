/* =====================================================================
   Owner dashboard (/admin). Only the owner can open this page.

   Parts of the page (each one has its own box so they can refresh separately):
     live     : who is online right now (checked every 5 seconds)
     tiles    : activated students, money received, net after costs (every minute)
     meter    : running-cost gauges, warnings, "What you pay"           (every minute)
     sim      : the "What if I had more students?" calculator           (when you move a slider)
     keys     : make and track activation keys                          (when you click)
     payments : recent Paystack payments                                (every minute)
   ===================================================================== */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const COLOR = OA.GAUGE_COLOR;                                  // { ok, watch, upgrade }
  const LEVEL = { ok: ["All good", "pill-green"], watch: ["Keep an eye on it", "pill-amber"], upgrade: ["Upgrade needed", "pill-red"] };

  let stats = null;                    // the last answer from /api/admin/stats
  let rate = null;                     // exchange rate typed by the owner (₦ per $1), or null = server default
  let liveHistory = [];                // last 30 live-user readings (for the little line chart)
  let newCodes = [];                   // keys made in this visit (shown at the top of the keys card)
  const sim = { live: 100, mauPerLive: 10, payingPct: 10, visitsPerMau: 12 };

  const when = (iso) => new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const rateQuery = () => (rate ? "rate=" + encodeURIComponent(rate) : "");

  /* ------------------------------ page skeleton (drawn once) ------------------------------ */
  function skeleton() {
    app.innerHTML = `
      <header class="row between wrap gap-3 pt-6">
        <a href="/" class="btn btn-ghost btn-sm">${OA.icon("ArrowLeft", 16)} Back to the app</a>
        <div class="row gap-3 xs muted"><a href="/admin/pro" class="btn btn-ghost btn-sm">${OA.icon("Crown", 14)} Pro</a><a href="/admin/question-bank" class="btn btn-ghost btn-sm">${OA.icon("Sparkles", 14)} Question bank</a><span id="updated"></span>${OA.themeButton()}</div>
      </header>
      <h1 class="display extrabold mt-6" style="font-size:2.25rem;letter-spacing:-.02em">Owner dashboard</h1>
      <p class="muted mt-1">Visible only to you. Live students, money, activation keys, and a running-cost meter for Render, Resend and Supabase.</p>
      <p id="error" role="alert" class="alert alert-warn mt-3 hidden"></p>

      <section class="live-row" aria-label="Live users" id="live"></section>
      <section class="mt-10" aria-label="Cost meter" id="meter"></section>
      <section class="glass sim mt-10" aria-label="What-if calculator" id="sim"></section>
      <section class="glass card-pad mt-10" aria-label="Activation keys" id="keys"></section>
      <section class="glass card-pad mt-10 hidden" aria-label="Recent payments" id="payments"></section>
      <p class="admin-footnote" id="footnote"></p>`;
    paintSimShell();
    paintKeysShell();
  }

  /* ------------------------------ live users + money tiles ------------------------------ */
  function paintLive(liveNow, inExam) {
    const s = stats;
    const ev = s.evaluation, m = ev.money;
    const spark = OA.sparkline({ data: liveHistory, max: Math.max(5, ...liveHistory), w: 300, h: 56, color: "#059669", empty: "Collecting live readings…" });
    const netColor = m.netNgn >= 0 ? COLOR.ok : COLOR.upgrade;
    OA.$("#live").innerHTML = `
      <div class="glass card-pad">
        <p class="live-label"><span class="live-dot"><span class="live-dot-ping"></span><span class="live-dot-core"></span></span> Live right now</p>
        <p class="live-count" aria-live="polite">${liveNow}</p>
        <p class="live-unit">${liveNow === 1 ? "live user" : "live users"}</p>
        <p class="xs muted mt-1">Each student counts once, even on two devices. Your own visits to this page are not counted.</p>
        <div class="mt-3">${spark}</div>
      </div>
      <div class="glass card-pad stat-grid">
        <div><p class="stat-name">Taking an exam now</p><p class="stat-num">${inExam}</p></div>
        <div><p class="stat-name">Peak today</p><p class="stat-num">${Math.max(s.extra.peakToday, liveNow)}</p></div>
        <div><p class="stat-name">Peak this month</p><p class="stat-num">${Math.max(s.usage.peakLive, liveNow)}</p></div>
        <div><p class="stat-name">Active this month</p><p class="stat-num">${OA.fmt(s.usage.mau)}</p></div>
      </div>
      <div class="glass card-pad stat-grid">
        <div><p class="stat-name">Activated students</p><p class="stat-num">${OA.fmt(s.usage.activated)}</p></div>
        <div><p class="stat-name">Activations this month</p><p class="stat-num">${OA.fmt(m.activationsMonth)}</p></div>
        <div><p class="stat-name">Received this month</p><p class="stat-num">${OA.nairaK(s.usage.revenueKobo)}</p></div>
        <div><p class="stat-name">Net after costs</p><p class="stat-num" style="color:${netColor}">${OA.naira(m.netNgn)}</p></div>
      </div>`;
  }

  /* ------------------------------ running-cost meter ------------------------------ */
  function paintMeter() {
    const s = stats, ev = s.evaluation, m = ev.money, P = s.plans;
    const [overallText, overallCls] = LEVEL[ev.overall];
    const gaugeValue = (x) => OA.fmt(x.used) + (x.unit === "GB" || x.unit === "MB" ? " " + x.unit : "");
    const gauges = ev.meters.map((x) => OA.gauge({ pct: x.projPct, status: x.status, title: `${x.service}: ${x.label}`, value: gaugeValue(x), sub: `of ${OA.fmt(x.limit)} ${x.unit}. On pace for ${OA.fmt(x.projected)}` })).join("");

    const icons = { upgrade: "Siren", watch: "TriangleAlert", info: "Info" };
    const colors = { upgrade: COLOR.upgrade, watch: COLOR.watch, info: "#64748b" };
    const warnings = ev.alerts.length === 0
      ? `<p class="row gap-2 mt-3" style="color:#047857">${OA.icon("CircleCheck", 18)} Nothing needs upgrading. Every service is comfortably inside its plan.</p>`
      : `<ul class="stack mt-3" style="gap:.75rem">${ev.alerts.map((a) => `<li class="alert-row" style="border-color:${colors[a.level]}">
          <span style="color:${colors[a.level]};margin-top:.125rem">${OA.icon(icons[a.level], 20)}</span>
          <div><p class="alert-title">${OA.esc(a.title)}</p><p class="alert-text">${OA.esc(a.text)}</p></div></li>`).join("")}</ul>`;

    const wsLabel = (w) => (w === "hobby" ? "Hobby" : "Pro");
    const rows = [
      ["Render server", P.render[ev.current.render], P.render[ev.recommended.render]],
      ["Render workspace", { label: wsLabel(ev.current.workspace), usd: P.workspaces[ev.current.workspace].usd }, { label: wsLabel(ev.recommended.workspace), usd: P.workspaces[ev.recommended.workspace].usd }],
      ["Resend (email)", P.resend[ev.current.resend], P.resend[ev.recommended.resend]],
      ["Supabase (database)", P.supabase[ev.current.supabase], P.supabase[ev.recommended.supabase]],
    ];
    const tableRows = rows.map(([name, cur, rec]) => `<tr><td>${name}</td><td>${OA.esc(cur.label)} (${OA.usd(cur.usd)})</td>
      <td class="${rec.label !== cur.label ? "tag-change" : ""}">${OA.esc(rec.label)} (${OA.usd(rec.usd)})</td></tr>`).join("");
    const bw = ev.costUsd.bandwidthOverage > 0 ? `<tr><td>Extra bandwidth</td><td colspan="2">${OA.usd(ev.costUsd.bandwidthOverage)} this month</td></tr>` : "";

    OA.$("#meter").innerHTML = `
      <div class="row wrap gap-3"><h2 class="h2">Running-cost meter</h2><span class="pill pill-lg ${overallCls}">${overallText}</span></div>
      <p class="small muted mt-1">Needles show how close each service is to its plan limit, based on this month's real usage and where it is heading by month end.</p>
      <div class="gauge-grid">${gauges}</div>
      <div class="meter-split mt-6">
        <div class="glass card-pad"><h3 class="h3">Warnings</h3>${warnings}</div>
        <div class="glass card-pad"><h3 class="h3">What you pay</h3>
          <table class="pay-table mt-3"><thead><tr><th>Service</th><th>Now</th><th>Recommended</th></tr></thead><tbody>${tableRows}${bw}
            <tr class="total"><td>Total per month</td><td>${OA.usd(ev.costUsd.current)} (${OA.naira(ev.costNgn.current)})</td><td>${OA.usd(ev.costUsd.recommended)} (${OA.naira(ev.costNgn.recommended)})</td></tr></tbody></table>
          <label class="rate-label">Exchange rate (₦ per $1):
            <input type="number" min="1" id="rate" class="rate-input" value="${rate || s.config.usdNgn}"></label>
          <p class="xs muted mt-2">This month: Paystack fees ${OA.naira(m.feesNgn)} (${OA.naira(s.feePerPaymentNgn)} on each ${OA.naira(s.priceNgn)} activation), ALOC calls ${OA.fmt(s.usage.alocQuestionCalls)} questions + ${OA.fmt(s.usage.alocExplainCalls)} explanations.</p>
          <p class="xs muted mt-1">You keep about <b>${OA.naira(m.perActivationNgn)}</b> from each activation. About <b>${OA.fmt(m.breakEvenActivations)}</b> new activations a month cover the recommended setup.</p>
        </div>
      </div>`;
    OA.$("#footnote").textContent = `Provider prices checked ${s.pricingAsOf}; they change, so confirm on each provider's pricing page before upgrading. Server capacity and bandwidth are estimates. Plans are read from RENDER_PLAN, RENDER_WORKSPACE, RESEND_PLAN and SUPABASE_PLAN, so update those when you upgrade.`;
  }

  function paintPayments() {
    const box = OA.$("#payments");
    if (!stats.payments.length) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    box.innerHTML = `<h2 class="h2" style="font-size:1.25rem">Recent payments</h2>
      <ul class="divide mt-3 small">${stats.payments.map((p) => `<li class="row between wrap gap-2" style="padding:.625rem 0">
        <span>${OA.esc(p.email)} <span class="mono xs muted" style="margin-left:.5rem">${OA.esc(p.reference)}</span></span>
        <span>${when(p.paidAt)} · <b>${OA.naira(p.amountNgn)}</b> <span class="xs muted">(fee ${OA.naira(p.feeNgn)})</span></span></li>`).join("")}</ul>`;
  }

  /* ------------------------------ what-if calculator ------------------------------ */
  const SLIDERS = [
    ["live", "Students online at the same time", 1, 2000, 1, ""],
    ["mauPerLive", "Active students per online student", 3, 30, 1, "×"],
    ["payingPct", "Students who activate", 1, 50, 1, "%"],
    ["visitsPerMau", "Visits per student per month", 2, 40, 1, ""],
  ];
  function paintSimShell() {
    OA.$("#sim").innerHTML = `
      <h2 class="h2">What if I had more students?</h2>
      <p class="small muted mt-1">Slide to a number of students online at the same time and see which plans you'd need and whether the money works.</p>
      <div class="sim-grid mt-5">
        <div class="stack" style="gap:1.25rem">
          ${SLIDERS.map(([key, label, min, max, step, unit]) => `<label class="slider-label">${label}: <span class="slider-value" id="val-${key}">${OA.fmt(sim[key])}${unit}</span>
            <input type="range" class="slider" min="${min}" max="${max}" step="${step}" value="${sim[key]}" data-sim="${key}" data-unit="${unit}"></label>`).join("")}
          <p class="sim-summary" id="sim-summary"></p>
        </div>
        <div id="sim-out"><p class="muted small">Working it out…</p></div>
      </div>`;
  }

  let simTimer = null;
  function askSim() {
    clearTimeout(simTimer);
    simTimer = setTimeout(async () => {
      const q = new URLSearchParams(Object.assign({}, sim));
      if (rate) q.set("rate", rate);
      const res = await OA.api("/api/admin/simulate?" + q).catch(() => null);
      if (!res || !res.ok) return;
      paintSimResult(res.data);
    }, 250);
  }
  function paintSimResult(d) {
    const rec = d.recommended, now = d.current, P = stats.plans;
    const bars = rec.meters.map((m) => {
      const cur = now.meters.find((x) => x.id === m.id);
      const tag = cur && cur.status === "upgrade" ? `<span class="tag-upgrade">upgrade</span>` : "";
      return `<li class="sim-bar"><span class="sim-bar-name">${OA.esc(m.service)}: ${OA.esc(m.label)}</span>
        <span class="progress grow"><i style="width:${Math.min(100, m.projPct)}%;background:${COLOR[m.status]}"></i></span>
        <span class="sim-bar-pct">${Math.round(m.projPct)}%${tag}</span></li>`;
    }).join("");
    const profit = rec.money.netNgn, profitColor = profit >= 0 ? COLOR.ok : COLOR.upgrade;
    OA.$("#sim-out").innerHTML = `
      <p class="xs muted mb-2">Bars show use of the <b>recommended</b> plans. A red tag means your current plan would not cope.</p>
      <ul class="stack" style="gap:.5rem">${bars}</ul>
      <div class="sim-tiles mt-5">
        <div class="sim-tile"><p class="tile-title">You would need</p><p class="small bold mt-1">Render ${OA.esc(P.render[rec.recommended.render].label)}, Resend ${OA.esc(P.resend[rec.recommended.resend].label)}, Supabase ${OA.esc(P.supabase[rec.recommended.supabase].label)}</p></div>
        <div class="sim-tile"><p class="tile-title">Running cost</p><p class="display extrabold" style="font-size:1.25rem;margin-top:.25rem">${OA.naira(rec.costNgn.recommended)}</p><p class="xs muted">${OA.usd(rec.costUsd.recommended)} per month</p></div>
        <div class="sim-tile" style="background:${profitColor}1A"><p class="tile-title">Profit per month</p><p class="display extrabold" style="font-size:1.25rem;margin-top:.25rem;color:${profitColor}">${OA.naira(profit)}</p><p class="xs muted">after Paystack fees</p></div>
      </div>`;
    OA.$("#sim-summary").innerHTML = `That is about <b>${OA.fmt(d.usage.mau)}</b> active students a month, <b>${OA.fmt(d.usage.activationsMonth)}</b> of them activating (${OA.naira(now.money.revenueNgn)} received that month at ${OA.naira(stats.priceNgn)} each, once). Estimates use typical habits; the real meters above use your actual data.`;
  }

  app.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.sim) {
      sim[el.dataset.sim] = Number(el.value);
      OA.$("#val-" + el.dataset.sim).textContent = OA.fmt(sim[el.dataset.sim]) + el.dataset.unit;
      askSim();
    }
  });

  /* ------------------------------ activation keys ------------------------------ */
  function paintKeysShell() {
    OA.$("#keys").innerHTML = `
      <h2 class="h2" style="font-size:1.25rem">Activation keys</h2>
      <p class="small muted mt-1">For students who pay you directly (bank transfer or an agent). Make a key, hand it over after you have the money, and the student types it on the payment page. Each key works once.
        An <b>activation key</b> (OAC-...) activates a student for life. A <b>Pro key</b> (PRO-...) adds ${OA.cfg.proDays || 30} days of TOKLAK Pro to a student who is already activated.</p>
      <form class="key-make mt-4" id="key-form">
        <label class="label">Kind<select class="select" id="key-kind"><option value="lifetime">Activation (${OA.naira(OA.cfg.price)}, for life)</option><option value="pro">TOKLAK Pro (${OA.naira(OA.cfg.proPrice || 2000)}, ${OA.cfg.proDays || 30} days)</option></select></label>
        <label class="label">How many (1 to 50)<input class="input" type="number" id="key-count" min="1" max="50" value="1"></label>
        <label class="label grow">Note (optional, only you see it)<input class="input" type="text" id="key-note" maxlength="80" placeholder="e.g. Agent Chika, Lagos"></label>
        <button class="btn btn-accent" type="submit" id="key-go">${OA.icon("Sparkles", 16)} Make keys</button>
      </form>
      <p id="key-msg" class="small mt-2"></p>
      <div id="key-new" class="mt-3"></div>
      <div class="row between wrap gap-2 mt-6"><h3 class="h3" style="font-size:1rem">Recent keys</h3><span id="key-print"></span></div>
      <div id="key-list" class="mt-2 small muted">Loading…</div>`;
  }

  function paintNewKeys() {
    const box = OA.$("#key-new");
    if (!newCodes.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="new-keys"><div class="row between wrap gap-2"><p class="small bold">New keys (copy them now, or find them in the list below)</p>
      <div class="row wrap gap-2"><button type="button" class="btn btn-ghost btn-sm" data-copy="${OA.esc(newCodes.join("\n"))}">${OA.icon("Check", 14)} Copy all</button>
        <a class="btn btn-accent btn-sm" href="/admin/vouchers?codes=${encodeURIComponent(newCodes.join(","))}" target="_blank" rel="noopener">${OA.icon("Printer", 14)} Export Printable Voucher Sheet</a></div></div>
      <ul class="mono mt-2">${newCodes.map((c) => `<li>${OA.esc(c)}</li>`).join("")}</ul></div>`;
  }

  async function loadKeys() {
    const res = await OA.api("/api/admin/keys").catch(() => null);
    const box = OA.$("#key-list");
    if (!res || !res.ok) { box.textContent = "Couldn't load the keys."; return; }
    const list = res.data.keys;
    const unused = list.filter((k) => !k.usedAt).map((k) => k.code).slice(0, 100);
    const printBox = OA.$("#key-print");
    if (printBox) printBox.innerHTML = unused.length ? `<a class="btn btn-ghost btn-sm" href="/admin/vouchers?codes=${encodeURIComponent(unused.join(","))}" target="_blank" rel="noopener">${OA.icon("Printer", 14)} Print all unused keys (${unused.length})</a>` : "";
    if (!list.length) { box.textContent = "No keys yet."; return; }
    box.innerHTML = `<ul class="divide">${list.map((k) => `<li class="key-item">
      <span class="mono bold">${OA.esc(k.code)}</span>${k.kind === "pro" ? ` <span class="pill pill-slate">Pro</span>` : ""}
      <span class="grow muted">${k.note ? OA.esc(k.note) : ""}</span>
      ${k.usedAt ? `<span class="pill pill-slate">Used ${when(k.usedAt)}${k.usedBy ? " by " + OA.esc(k.usedBy) : ""}</span>`
                 : `<span class="pill pill-green">Unused</span><button type="button" class="btn btn-ghost btn-sm" data-copy="${OA.esc(k.code)}">Copy</button>`}
      <span class="xs faint">${when(k.createdAt)}</span></li>`).join("")}</ul>`;
  }

  async function copyText(text, button) {
    try { await navigator.clipboard.writeText(text); }
    catch (err) {                                            // older browsers: select a hidden box and copy
      const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); } catch (e2) { /* ignore */ }
      t.remove();
    }
    const old = button.innerHTML; button.textContent = "Copied";
    setTimeout(() => { button.innerHTML = old; }, 1200);
  }

  OA.on(app, "click", "[data-copy]", (e, el) => copyText(el.dataset.copy, el));
  app.addEventListener("submit", async (e) => {
    if (e.target.id !== "key-form") return;
    e.preventDefault();
    const btn = OA.$("#key-go"), msg = OA.$("#key-msg");
    btn.disabled = true; msg.textContent = ""; msg.className = "small mt-2";
    const res = await OA.api("/api/admin/keys", { body: { count: Number(OA.$("#key-count").value) || 1, note: OA.$("#key-note").value, kind: OA.$("#key-kind").value } }).catch(() => null);
    btn.disabled = false;
    if (!res || !res.ok) { msg.textContent = (res && res.data.error) || "Couldn't make keys. Try again."; msg.classList.add("text-bad"); return; }
    newCodes = res.data.keys.concat(newCodes).slice(0, 50);
    msg.textContent = `Made ${res.data.keys.length} key${res.data.keys.length === 1 ? "" : "s"}.`;
    paintNewKeys(); loadKeys();
  });

  /* ------------------------------ loading data ------------------------------ */
  function showError(text) {
    const box = OA.$("#error");
    if (!box) return;
    box.textContent = text || "";
    box.classList.toggle("hidden", !text);
  }

  async function loadStats() {
    const res = await OA.api("/api/admin/stats" + (rateQuery() ? "?" + rateQuery() : "")).catch(() => null);
    if (!res || !res.ok) {
      if (!stats) app.innerHTML = `<p class="admin-loading">Couldn't load the owner dashboard. Refresh the page.</p>`;
      else showError("Couldn't refresh the usage numbers. Retrying.");
      return false;
    }
    const first = !stats;
    stats = res.data;
    if (first) skeleton();
    showError("");
    OA.$("#updated").textContent = "Updated " + new Date(stats.generatedAt).toLocaleTimeString("en-NG");
    const last = liveHistory[liveHistory.length - 1];
    paintLive(last === undefined ? stats.extra.liveNow : last, lastInExam === null ? stats.extra.inExam : lastInExam);
    paintMeter(); paintPayments();
    if (first) { askSim(); loadKeys(); }
    return true;
  }

  let lastInExam = null;
  async function pollLive() {
    if (!stats || document.visibilityState !== "visible") return;
    const res = await OA.api("/api/admin/live").catch(() => null);
    if (!res || !res.ok) return;
    liveHistory = liveHistory.slice(-29).concat(res.data.live);
    lastInExam = res.data.inExam;
    paintLive(res.data.live, res.data.inExam);
  }

  // The owner types a new exchange rate: reload the numbers with it (fires when they leave the box or press Enter).
  app.addEventListener("change", async (e) => {
    if (e.target.id !== "rate") return;
    const v = Number(e.target.value);
    rate = v > 0 ? v : null;
    await loadStats();
    askSim();
  });

  // Start now, then keep refreshing. (If the first try fails, the timers below try again.)
loadStats().then(pollLive);
setInterval(pollLive, 5000);
setInterval(loadStats, 60000);
})();
