/* =====================================================================
   TOKLAK Pro page (/pro).
   * Not Pro yet: shows what Pro gives and sends the student to the payment page.
   * Pro: score target, predicted JAMB score and its weekly trend, today's plan (ticked off from the results on this phone),
     the "Improve or next month is free" progress, the Saturday National Mock and the parent report email.
   All numbers come from /api/pro/overview (services/target.py and services/pro.py).
   ===================================================================== */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const PRO = "#7c3aed";
  const S = { data: null, courses: [], board: null, local: [], editing: false, msg: {}, busy: {}, natPick: [] };

  const label = (slug) => OA.subjectLabel(slug);
  const utmeSubjects = () => (window.OA_CATALOG ? window.OA_CATALOG.subjects : []).filter((s) => s.slug !== "english" && s.jamb > 0 && (s.exams || ["jamb"]).includes("jamb"));
  const fmtDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long" });
  const fmtDay = (ms) => new Date(ms).toLocaleString("en-NG", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  const note = (key) => (S.msg[key] ? `<p class="small mt-2" role="status">${OA.esc(S.msg[key])}</p>` : "");

  /* ------------------------------ not Pro yet ------------------------------ */
  function offerHtml(d) {
    const items = [
      "Your score target: choose your course and university and see the score you need",
      "Predicted JAMB score after every mock, with your progress week by week",
      "A daily plan that closes the gap between your score and your target",
      "Improve or next month is free: do 3 full mocks a week for 4 weeks; if your predicted score does not go up, your next month is free",
      "A weekly email report to your parent or guardian",
      "Saturday National Mock: the same paper for every Pro student, a national ranking and monthly prizes for the Top 3",
      "No daily limits on the AI tutor and the theory grader",
    ];
    const action = d.isActivated
      ? `<a href="/billing#pro" class="btn btn-pro btn-block mt-6">${OA.icon("Sparkles", 18)} Get Pro: ${OA.naira(d.proPrice)} for ${d.proDays} days</a>`
      : `<p class="alert alert-warn mt-6">Pro is an extra on top of your activation (${OA.esc(OA.cfg.priceLine)}). Activate first, then add Pro.</p>
         <a href="/billing" class="btn btn-accent btn-block mt-3">${OA.icon("Crown", 18)} Activate for ${OA.naira(OA.cfg.price)}</a>`;
    return `<section class="glass pro-card mt-6" style="max-width:40rem">
      <span class="pro-badge">${OA.icon("Sparkles", 14)} TOKLAK Pro</span>
      <h1 class="h1 mt-3" style="font-size:2rem">Turn practice into your admission score</h1>
      <p class="muted mt-2">About ${OA.naira(Math.round(d.proPrice / d.proDays))} a day. It does not renew by itself.</p>
      <ul class="offer-list">${items.map((t) => `<li>${OA.icon("Check", 16)}<span>${OA.esc(t)}</span></li>`).join("")}</ul>
      ${action}</section>`;
  }

  /* ------------------------------ target and prediction ------------------------------ */
  function targetHtml(d) {
    const t = d.target;
    if (!t || S.editing) return targetFormHtml(d);
    const goal = t.course || t.university ? `${OA.esc(t.course || "Your course")}${t.university ? " at " + OA.esc(t.university) : ""}` : "Your target";
    const predicted = d.predicted;
    const ring = OA.ring({ value: predicted ? (predicted / 400) * 100 : 0, size: 150, stroke: 13, color: PRO,
      inner: `<div><p class="big-num">${predicted ?? "?"}</p><p class="xs faint">predicted /400</p></div>` });
    let gapLine;
    if (predicted == null) gapLine = `<p class="small muted mt-2">To predict your score, finish at least one test of 10+ questions in each of: <b>${d.missing.map(label).map(OA.esc).join(", ")}</b>.</p>`;
    else if (d.gap > 0) gapLine = `<span class="gap-pill bad mt-2">${d.gap} more marks to reach ${t.score}</span>`;
    else gapLine = `<span class="gap-pill ok mt-2">On target: ${Math.abs(d.gap)} marks above ${t.score}</span>`;
    const marks = Object.entries(d.marks || {}).map(([s, m]) => `<span>${OA.esc(label(s))}: <b>${m}</b></span>`).join("");
    const days = d.daysToExam != null && d.daysToExam >= 0 ? `<p class="small muted mt-2">${d.daysToExam} day${d.daysToExam === 1 ? "" : "s"} to your exam.</p>` : "";
    return `<section class="glass pro-card"><div class="row between wrap gap-2"><h2 class="h3">${OA.icon("Target", 18)} Your score target</h2>
        <button type="button" class="btn btn-ghost btn-sm" data-act="edit">Change</button></div>
      <div class="target-hero mt-3">${ring}<div>
        <p class="semibold">${goal}</p>
        <p class="mt-1">Target: <b>${t.score}/400</b></p>
        ${gapLine}${days}
        ${marks ? `<div class="marks">${marks}</div>` : ""}
        <p class="note">The prediction comes from your practice tests (newest count most). It is an estimate, not a promise of your real score.</p>
      </div></div></section>`;
  }

  function targetFormHtml(d) {
    const t = d.target || {};
    const chosen = (t.subjects && t.subjects.length === 3) ? t.subjects : (d.four ? d.four.slice(1) : []);
    S.formPick = S.formPick || chosen.slice();
    const courses = S.courses.map((c) => `<option value="${c.id}">${OA.esc(c.university)}: ${OA.esc(c.course)} (cut-off ${c.cutoff})</option>`).join("");
    const chips = utmeSubjects().map((s) => `<button type="button" class="chip${S.formPick.includes(s.slug) ? " on" : ""}" style="--accent:${PRO}" data-tpick="${s.slug}">${OA.esc(s.label)}</button>`).join("");
    return `<section class="glass pro-card"><h2 class="h3">${OA.icon("Target", 18)} Set your score target</h2>
      <p class="small muted mt-1">Choose your course and university to use its cut-off mark, or type your own target score.</p>
      <form id="target-form">
        ${courses ? `<label class="label mt-3">Course and university<select class="select" id="t-course"><option value="">I'll type my own</option>${courses}</select></label>` : ""}
        <div class="form-grid">
          <label class="label">University<input class="input" id="t-uni" maxlength="80" value="${OA.esc(t.university || "")}" placeholder="e.g. University of Nigeria, Nsukka"></label>
          <label class="label">Course<input class="input" id="t-course-name" maxlength="80" value="${OA.esc(t.course || "")}" placeholder="e.g. Medicine and Surgery"></label>
          <label class="label">Target score (100 to 400)<input class="input" id="t-score" type="number" min="100" max="400" value="${t.score || ""}" placeholder="e.g. 260"></label>
          <label class="label">Exam date (optional)<input class="input" id="t-date" type="date" value="${t.examDate || ""}"></label>
        </div>
        <p class="label mt-3">Your 3 subjects besides Use of English (${S.formPick.length}/3)</p>
        <div class="subject-pick">${chips}</div>
        <div class="row gap-2 mt-4"><button class="btn btn-pro" type="submit">Save my target</button>
          ${d.target ? `<button type="button" class="btn btn-ghost" data-act="cancel">Cancel</button>` : ""}</div>
        ${note("target")}
      </form></section>`;
  }

  function chartHtml(d) {
    const pts = (d.history || []);
    const have = pts.filter((p) => p.score != null);
    if (have.length < 2) return `<section class="glass pro-card"><h2 class="h3">${OA.icon("Flame", 18)} Your progress</h2>
      <p class="small muted mt-2">Your weekly line appears after two weeks with a prediction. Keep taking full mocks.</p></section>`;
    const W = 560, H = 200, L = 34, R = 10, T = 12, B = 26;
    const target = d.target ? d.target.score : null;
    const values = have.map((p) => p.score).concat(target ? [target] : []);
    let lo = Math.max(0, Math.floor((Math.min(...values) - 20) / 20) * 20), hi = Math.min(400, Math.ceil((Math.max(...values) + 20) / 20) * 20);
    if (hi - lo < 60) hi = Math.min(400, lo + 60);
    const x = (i) => L + (i / (pts.length - 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let path = "", started = false;
    pts.forEach((p, i) => { if (p.score == null) { started = false; return; } path += `${started ? "L" : "M"}${x(i).toFixed(1)},${y(p.score).toFixed(1)} `; started = true; });
    const grid = [lo, Math.round((lo + hi) / 2), hi].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
    const dots = pts.map((p, i) => (p.score == null ? "" : `<circle cx="${x(i)}" cy="${y(p.score)}" r="4" fill="${PRO}"><title>${p.week}: ${p.score}</title></circle>`)).join("");
    const labels = pts.map((p, i) => (i % 2 === pts.length % 2 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${new Date(p.week).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}</text>` : "")).join("");
    const tline = target && target >= lo && target <= hi ? `<line x1="${L}" x2="${W - R}" y1="${y(target)}" y2="${y(target)}" stroke="#059669" stroke-dasharray="6 5" stroke-width="2"/><text x="${W - R}" y="${y(target) - 6}" text-anchor="end" style="fill:#059669;opacity:1">target ${target}</text>` : "";
    const first = have[0].score, last = have[have.length - 1].score;
    return `<section class="glass pro-card"><h2 class="h3">${OA.icon("Flame", 18)} Your progress</h2>
      <p class="small muted mt-1">You were <b>${first}</b> → now <b>${last}</b>${target ? `. Target <b>${target}</b>` : ""}.</p>
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Predicted score by week, from ${first} to ${last}">${grid}${tline}
        <path d="${path}" fill="none" stroke="${PRO}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${dots}${labels}</svg></section>`;
  }

  /* ------------------------------ today's plan ------------------------------ */
  function isDone(item) {
    const today = new Date().toLocaleDateString("en-CA");
    return S.local.some((r) => {
      if (new Date(r.finishedAt).toLocaleDateString("en-CA") !== today) return false;
      const n = (r.questions || []).length || (r.subjects || []).reduce((a, x) => a + x.total, 0);
      if (n < (item.minQuestions || 1)) return false;
      if (item.mode === "any") return true;
      if (item.mode === "jamb") return r.mode === "jamb" || r.mode === "national";
      if (item.mode === "national") return r.mode === "national";
      const subj = (r.subjects || []).map((x) => x.subject);
      if (item.subject && !subj.includes(item.subject)) return false;
      if (item.mode === "topic") return r.mode === "topic";
      return true;
    });
  }

  function startLink(item) {
    const q = new URLSearchParams();
    if (item.mode === "topic") { q.set("go", "topic"); q.set("subject", item.subject); q.set("topic", item.topic); q.set("n", "10"); }
    else if (item.mode === "waec") { q.set("go", "subject"); q.set("subject", item.subject); q.set("n", String(item.minQuestions || 20)); }
    else if (item.mode === "jamb") { q.set("go", "jamb"); (S.data.four || []).slice(1).forEach((s) => q.append("s", s)); }
    else if (item.mode === "national") return "#national";
    else return "/";
    return "/?" + q.toString();
  }

  function planHtml(d) {
    const items = (d.plan && d.plan.items) || [];
    if (!items.length) return `<section class="glass pro-card"><h2 class="h3">${OA.icon("Sparkles", 18)} Today's plan</h2>
      <p class="small muted mt-2">Set your target and take a few tests: your plan appears here.</p></section>`;
    const done = items.filter(isDone).length;
    const rows = items.map((it) => {
      const ok = isDone(it);
      return `<li class="plan-item${ok ? " done" : ""}"><span class="tick">${ok ? OA.icon("Check", 14) : ""}</span><span class="plan-text">${OA.esc(it.text)}</span>
        ${ok ? "" : `<a class="btn btn-ghost btn-sm" href="${startLink(it)}">Start</a>`}</li>`;
    }).join("");
    return `<section class="glass pro-card"><div class="row between wrap gap-2"><h2 class="h3">${OA.icon("Sparkles", 18)} Today's plan</h2>
      <span class="pill ${done === items.length ? "pill-green" : "pill-slate"}">${done}/${items.length} done</span></div>
      <ul class="plan-list">${rows}</ul>
      <p class="note">Aim for about ${d.plan.questionsPerDay} questions today. Items tick themselves when you finish them on this phone.</p></section>`;
  }

  /* ------------------------------ the guarantee ------------------------------ */
  function guaranteeHtml(d) {
    const g = d.guarantee;
    const head = `<h2 class="h3">${OA.icon("ShieldCheck", 18)} Improve or next month is free</h2>
      <p class="small muted mt-1">Do at least 3 full JAMB mocks (2 hours, 4 subjects) every week for 4 weeks. If your predicted score does not go up, your next month of Pro is free. It is checked automatically when your Pro month ends.</p>`;
    if (!g) return `<section class="glass pro-card">${head}</section>`;
    const weeks = g.weeks.map((w) => {
      const cls = w.mocks >= w.needed ? "met" : w.past ? "missed" : "";
      return `<div class="week ${cls}${w.current ? " now" : ""}"><b>${w.mocks}/${w.needed}</b>Week ${w.week}${w.current ? "<br>(this week)" : ""}</div>`;
    }).join("");
    const status = g.granted ? `<p class="alert alert-ok mt-3">A free month was added for this period.</p>`
      : g.onTrack ? `<p class="small mt-3" style="color:#059669"><b>You are on track for the promise.</b></p>`
      : `<p class="small mt-3" style="color:#b45309">A week was missed, so this month is no longer covered. The next month starts fresh.</p>`;
    return `<section class="glass pro-card">${head}<div class="weeks">${weeks}</div>${status}</section>`;
  }

  /* ------------------------------ Saturday National Mock ------------------------------ */
  function nationalHtml() {
    const b = S.board;
    if (!b) return `<section class="glass pro-card" id="national"><h2 class="h3">${OA.icon("Trophy", 18)} Saturday National Mock</h2><p class="small muted mt-2">Loading…</p></section>`;
    const w = b.window;
    const pick = S.natPick.length ? S.natPick : ((S.data && S.data.four) ? S.data.four.slice(1) : []);
    S.natPick = pick;
    const chips = utmeSubjects().map((s) => `<button type="button" class="chip${pick.includes(s.slug) ? " on" : ""}" style="--accent:${PRO}" data-npick="${s.slug}">${OA.esc(s.label)}</button>`).join("");
    let action;
    if (b.you && b.week === w.saturday) action = `<p class="alert alert-ok mt-3">You scored <b>${b.you.score}/400</b> this Saturday: rank <b>${b.you.rank}</b> of ${b.you.of}.</p>`;
    else if (w.open) action = `<p class="small mt-3"><b>Open now</b> until ${new Date(w.closesAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}. 2 hours, one attempt, marked by the server.</p>
        <p class="label mt-3">Use of English + your 3 subjects (${pick.length}/3)</p><div class="subject-pick">${chips}</div>
        <label class="label mt-3">Your name on the ranking<input class="input" id="nat-name" maxlength="20" value="${OA.esc(OA.getName())}" placeholder="e.g. Chidera M"></label>
        <button type="button" class="btn btn-pro mt-3" data-act="national" ${S.busy.national || pick.length !== 3 ? "disabled" : ""}>${S.busy.national ? OA.icon("Loader2", 16, "spin") + " Preparing your paper…" : OA.icon("Play", 16) + " Start the National Mock"}</button>`;
    else action = `<p class="small mt-3">Next one: <b>${fmtDay(w.opensAt)}</b> (you can start until ${new Date(w.closesAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}).</p>`;
    const top = b.top.length ? `<ol class="board">${b.top.map((r) => `<li class="${r.isYou ? "you" : ""}"><span class="medal">${r.rank}</span><span>${OA.esc(r.name)}${r.isYou ? " (you)" : ""}</span><span class="mono">${r.score}/400</span><span class="xs faint">${OA.formatTime(r.seconds)}</span></li>`).join("")}</ol>`
      : `<p class="small muted mt-2">No scores yet for ${OA.esc(fmtDate(b.week))}.</p>`;
    const month = b.month && b.month.top.length ? `<p class="semibold mt-4">${OA.esc(b.month.month)}: prize places so far</p><ol class="board">${b.month.top.map((r) => `<li><span class="medal">${["🥇", "🥈", "🥉"][r.rank - 1]}</span><span>${OA.esc(r.name)}</span><span class="mono">${r.score}/400</span><span class="xs faint">${OA.formatTime(r.seconds)}</span></li>`).join("")}</ol>` : "";
    return `<section class="glass pro-card" id="national"><h2 class="h3">${OA.icon("Trophy", 18)} Saturday National Mock</h2>
      <p class="small muted mt-1">Every Saturday, every Pro student gets the same paper. The Top 3 of each month (best Saturday score) win data or airtime.</p>
      ${action}${note("national")}
      <p class="semibold mt-4">Ranking for ${OA.esc(fmtDate(b.week))}</p>${top}${month}</section>`;
  }

  /* ------------------------------ parent report ------------------------------ */
  function parentHtml(d) {
    return `<section class="glass pro-card"><h2 class="h3">${OA.icon("Mail", 18)} Weekly report to your parent</h2>
      <p class="small muted mt-1">Every Sunday we email your parent or guardian: tests finished, time practised, scores, weak topics and your progress to your target.</p>
      <form id="parent-form" class="row wrap gap-2 mt-3">
        <input class="input grow" id="parent-email" type="email" maxlength="254" value="${OA.esc(d.parentEmail || "")}" placeholder="parent@example.com" aria-label="Parent's email">
        <button class="btn btn-pro" type="submit">Save</button></form>${note("parent")}</section>`;
  }

  /* ------------------------------ page ------------------------------ */
  function render() {
    const d = S.data;
    const head = `<header class="pro-top"><a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>
      <div class="row gap-2">${d && d.isPro ? `<span class="pro-badge">${OA.icon("Sparkles", 14)} Pro${d.proUntil ? " until " + new Date(d.proUntil).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : ""}</span>` : ""}${OA.themeButton()}</div></header>`;
    if (!d) { app.innerHTML = head + `<p class="muted mt-8">Loading…</p>`; return; }
    if (!d.isPro) { app.innerHTML = `<div class="pro-page">${head}${offerHtml(d)}</div>`; return; }
    app.innerHTML = `<div class="pro-page">${head}
      <div class="pro-grid two">${targetHtml(d)}${planHtml(d)}</div>
      <div class="pro-grid two">${chartHtml(d)}${guaranteeHtml(d)}</div>
      <div class="pro-grid two">${nationalHtml()}${parentHtml(d)}</div>
      ${d.isPro && d.proUntil ? `<p class="small muted mt-6">Pro runs until ${new Date(d.proUntil).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}. <a href="/billing#pro">Add ${OA.cfg.proDays || 30} more days</a>.</p>` : ""}</div>`;
  }

  async function load() {
    const res = await OA.api("/api/pro/overview").catch(() => null);
    if (res && res.status === 401) { window.location.href = "/login?next=/pro"; return; }
    if (!res || !res.ok) { app.innerHTML = `<p class="alert alert-error mt-8">Could not load TOKLAK Pro. Check your connection and try again.</p>`; return; }
    S.data = res.data;
    S.local = (await OA.db.get("results").catch(() => [])) || [];
    render();
    if (!S.data.isPro) return;
    OA.syncPending();                                     // send results finished offline, so the prediction includes them
    const [courses, board] = await Promise.all([OA.api("/api/pro/courses").catch(() => null), OA.api("/api/national").catch(() => null)]);
    if (courses && courses.ok) S.courses = courses.data.courses || [];
    if (board && board.ok) S.board = board.data;
    render();
  }

  /* ------------------------------ actions ------------------------------ */
  OA.on(app, "click", "[data-act]", async (e, el) => {
    const act = el.dataset.act;
    if (act === "edit") { S.editing = true; S.formPick = null; render(); }
    else if (act === "cancel") { S.editing = false; render(); }
    else if (act === "national") startNational();
  });
  OA.on(app, "click", "[data-tpick]", (e, el) => {
    const slug = el.dataset.tpick, list = S.formPick || [];
    S.formPick = list.includes(slug) ? list.filter((x) => x !== slug) : list.length < 3 ? list.concat(slug) : list;
    keepForm(() => render());
  });
  OA.on(app, "click", "[data-npick]", (e, el) => {
    const slug = el.dataset.npick, list = S.natPick;
    S.natPick = list.includes(slug) ? list.filter((x) => x !== slug) : list.length < 3 ? list.concat(slug) : list;
    const name = OA.$("#nat-name"); if (name) OA.setName(name.value);
    render();
  });
  app.addEventListener("change", (e) => {
    if (e.target.id !== "t-course") return;
    const c = S.courses.find((x) => String(x.id) === e.target.value);
    if (!c) return;
    OA.$("#t-uni").value = c.university; OA.$("#t-course-name").value = c.course; OA.$("#t-score").value = c.cutoff;
  });

  // Re-drawing the form would wipe what the student typed: keep the typed values.
  function keepForm(redraw) {
    const ids = ["t-uni", "t-course-name", "t-score", "t-date"];
    const saved = Object.fromEntries(ids.map((id) => [id, (OA.$("#" + id) || {}).value]));
    redraw();
    ids.forEach((id) => { const el = OA.$("#" + id); if (el && saved[id] != null) el.value = saved[id]; });
  }

  app.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "target-form") {
      const body = { university: OA.$("#t-uni").value, course: OA.$("#t-course-name").value, score: Number(OA.$("#t-score").value),
                     examDate: OA.$("#t-date").value, subjects: S.formPick || [] };
      const res = await OA.api("/api/pro/target", { body }).catch(() => null);
      if (!res || !res.ok) { S.msg.target = (res && res.data.error) || "Could not save. Check your connection."; keepForm(render); return; }
      S.msg.target = ""; S.editing = false; S.formPick = null; S.natPick = [];
      await load();
    } else if (e.target.id === "parent-form") {
      const res = await OA.api("/api/pro/parent", { body: { email: OA.$("#parent-email").value } }).catch(() => null);
      S.msg.parent = !res ? "Could not save. Check your connection." : !res.ok ? res.data.error : res.data.parentEmail ? "Saved. The first report arrives on Sunday." : "Removed. No more reports will be sent.";
      if (res && res.ok) S.data.parentEmail = res.data.parentEmail;
      render();
    }
  });

  async function startNational() {
    const name = OA.setName((OA.$("#nat-name") || {}).value || OA.getName());
    S.busy.national = true; S.msg.national = ""; render();
    const res = await OA.api("/api/national/start", { body: { subjects: S.natPick, name } }).catch(() => null);
    S.busy.national = false;
    if (!res || !res.ok) { S.msg.national = (res && res.data.error) || "Could not start. Check your connection."; render(); return; }
    const d = res.data, now = Date.now();
    // Time left is worked out from the SERVER's clock, so a phone with the wrong date or time still gets the right 2 hours.
    const dur = Math.max(60, Math.min(7200, Math.round((d.endsAt - (d.serverNow || now)) / 1000)));
    await OA.db.set("session", {
      id: OA.newId(), mode: "national", national: true, examType: "utme", subjects: d.subjects, questions: d.questions, answers: {}, flagged: {},
      current: 0, startedAt: now, endsAt: now + dur * 1000, remaining: dur, durationSec: 7200, source: "national",
    });
    window.location.href = "/exam";
  }

  load();
})();
