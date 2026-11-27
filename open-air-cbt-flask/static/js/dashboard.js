/* =====================================================================
   Dashboard (the home page).
   Shows progress, lets the student choose an exam, downloads the questions and starts it.

   How this file works:
     * `state` holds everything the page needs (chosen mode, subjects, results ...).
     * render() builds the page's HTML from `state`.
     * When the student clicks something we change `state` and call render() again.
   ===================================================================== */
(function () {
  "use strict";

  const JAMB = OA.JAMB, WAEC = OA.WAEC;
  const app = document.getElementById("app");

  const MODES = [
    { id: "jamb", title: "JAMB UTME mock", sub: "English + 3 subjects, 2 hours, scored out of 400", icon: "GraduationCap" },
    { id: "waec", title: "WAEC subject practice", sub: "One subject, any year, scored in percent with a grade", icon: "BookOpenCheck" },
    { id: "topic", title: "Topic drill", sub: "Short, targeted sets on a single syllabus topic", icon: "Target" },
  ];

  const state = {
    me: null,                       // the signed-in student (from /api/me)
    online: navigator.onLine,
    mode: "jamb",                   // "jamb" | "waec" | "topic"
    examType: "utme",               // only used in topic mode
    picked: ["mathematics", "physics", "chemistry"],   // the 3 JAMB subjects besides English
    single: "mathematics",          // the subject for waec / topic mode
    year: "", topic: "", count: 40,
    loading: false,
    error: null,                    // { text, upgrade }
    results: [],                    // finished tests stored on this device
    remote: [],                     // summaries of tests finished on other devices
    active: null,                   // an unfinished exam saved on this device
  };

  /* ------------------------------ small calculations ------------------------------ */
  // Until /api/me answers we assume "activated" so the page does not flash locked boxes; the server enforces the real rule.
  const isActivated = () => (state.me ? state.me.isActivated : true);
  const examTypeNow = () => (state.mode === "jamb" ? "utme" : state.mode === "waec" ? "waec" : state.examType);
  const accentNow = () => (examTypeNow() === "utme" ? JAMB : WAEC);
  const subjectsNow = () => (state.mode === "jamb" ? ["english"].concat(state.picked) : [state.single]);
  const perSubject = (s) => (state.mode === "jamb" ? (s === "english" ? 60 : 40) : state.count);
  const totalQuestions = () => subjectsNow().reduce((sum, s) => sum + perSubject(s), 0);
  const durationSec = () => (state.mode === "jamb" ? 7200 : totalQuestions() * 60);

  // Free demo: how many free questions are left in a subject (null = no limit because activated).
  function freeLeft(subject) {
    if (isActivated() || !state.me || !state.me.freeLeft) return null;
    const n = state.me.freeLeft[subject];
    return typeof n === "number" ? n : OA.cfg.freePerSubject;
  }
  // The choices in the "number of questions" box.
  function countOptions() {
    if (isActivated()) return [10, 20, 30, 40, 50, 60];
    const left = freeLeft(state.single) || 0;
    return [5, 10].filter((n) => n <= left).concat(left > 0 && left < 5 ? [left] : []);
  }
  function clampCount() {
    const opts = countOptions();
    if (opts.length && !opts.includes(state.count)) state.count = opts[opts.length - 1];
  }

  // All finished tests (this device + other devices), newest first.
  function allResults() {
    const local = new Set(state.results.map((r) => r.id));
    const mine = state.results.map((r) => ({ id: r.id, finishedAt: r.finishedAt, percent: r.percent }));
    const other = state.remote.filter((r) => !local.has(r.id));
    return mine.concat(other).sort((a, b) => b.finishedAt - a.finishedAt);
  }
  // The topic you got wrong most often on this device (needs at least 3 questions of evidence).
  function weakestTopic() {
    const totals = {};
    for (const r of state.results) {
      for (const [key, v] of Object.entries(r.topics || {})) {
        const t = (totals[key] = totals[key] || { c: 0, t: 0 });
        t.c += v.correct; t.t += v.total;
      }
    }
    const list = Object.entries(totals).filter(([, v]) => v.t >= 3).map(([k, v]) => ({ k, pct: (v.c / v.t) * 100 })).sort((a, b) => a.pct - b.pct);
    if (!list.length || list[0].pct >= 85) return null;
    const [label, topic] = list[0].k.split("::");
    const subject = OA.SUBJECTS.find((s) => s.label === label);
    return subject ? { slug: subject.slug, label, topic, pct: Math.round(list[0].pct) } : null;
  }

  /* ------------------------------ drawing the page ------------------------------ */
  function chip(label, on, attrs) {
    return `<button type="button" class="chip${on ? " on" : ""}" ${attrs}>${OA.esc(label)}</button>`;
  }

  function headerHtml() {
    const me = state.me;
    let plan = "";
    if (me) {
      if (isActivated()) plan = `<span class="plan-pill">${OA.icon("Crown", 14)} ${me.isAdmin ? "Owner" : "Activated"}</span>`;
      else plan = `<a href="/billing" class="btn btn-accent btn-sm">${OA.icon("Crown", 15)} Activate ${OA.naira(OA.cfg.price)} once</a>`;
    }
    return `<header class="dash-header">
      <a href="/" class="brand"><div class="brand-mark">O</div><span class="brand-name">OPEN AIR CBT</span></a>
      <div class="row wrap gap-2">
        ${state.online ? "" : `<span class="offline-pill">${OA.icon("WifiOff", 14)} Offline</span>`}
        ${plan}
        ${me && me.isAdmin ? `<a href="/admin" class="btn btn-ghost btn-icon" aria-label="Owner dashboard" title="Owner dashboard">${OA.icon("ShieldCheck", 18)}</a>` : ""}
        ${OA.themeButton()}
        ${me ? `<button type="button" class="btn btn-ghost btn-icon" data-action="logout" aria-label="Sign out" title="Sign out ${OA.esc(me.email)}">${OA.icon("LogOut", 18)}</button>` : ""}
      </div></header>`;
  }

  function demoBannerHtml() {
    if (isActivated()) return "";
    return `<section class="glass demo-banner fade-up" aria-label="Free demo">
      <div><p class="h3">Free demo</p>
      <p class="small muted">${OA.cfg.freePerSubject} free questions in every subject, so you can try the app first.<br><b>${OA.esc(OA.cfg.priceLine)}</b></p></div>
      <a href="/billing" class="btn btn-accent">${OA.icon("Crown", 16)} Activate for ${OA.naira(OA.cfg.price)}</a></section>`;
  }

  function resumeHtml() {
    const a = state.active;
    if (!a) return "";
    return `<div class="glass resume-card fade-up"><div>
      <p class="h3">Unfinished ${a.mode === "jamb" ? "JAMB mock" : "practice test"}</p>
      <p class="small muted">${Object.keys(a.answers).length} of ${a.questions.length} answered</p></div>
      <button type="button" class="btn btn-accent" style="background:${a.examType === "utme" ? JAMB : WAEC}" data-action="resume">${OA.icon("RotateCcw", 16)} Resume exam</button></div>`;
  }

  function progressHtml() {
    const all = allResults();
    const recent = all.slice(0, 8).reverse().map((r) => r.percent);
    const last5 = all.slice(0, 5);
    const readiness = all.length ? Math.round(last5.reduce((a, r) => a + r.percent, 0) / last5.length) : 0;
    const streak = OA.streakOf(all);
    return `<section class="stat-grid" aria-label="Your progress">
      <div class="glass stat-card">
        <div class="stat-icon" style="background:#ffedd5;color:#ea580c">${OA.icon("Flame", 28)}</div>
        <div><p class="display extrabold stat-number">${streak}<span class="stat-unit">${streak === 1 ? "day" : "days"}</span></p>
        <p class="small muted">${streak ? "Study streak" : "Finish a test today to start a streak"}</p></div></div>
      <div class="glass stat-card">
        ${OA.ring({ value: readiness, size: 84, stroke: 9, color: readiness >= 60 ? JAMB : WAEC, inner: `<span class="display extrabold" style="font-size:1.125rem">${readiness}</span>` })}
        <div><p class="h3" style="font-size:1rem">Readiness score</p><p class="small muted">${all.length ? "Average of your last 5 tests" : "Appears after your first test"}</p></div></div>
      <div class="glass stat-card stat-wide">
        <div class="grow"><p class="h3" style="font-size:1rem">Recent performance</p>
        <div class="row between mt-1" style="align-items:flex-end">${OA.sparkline({ data: recent, color: accentNow() })}
        ${all[0] ? `<span class="display extrabold" style="font-size:1.5rem">${Math.round(all[0].percent)}%</span>` : ""}</div></div></div>
    </section>`;
  }

  function drillHtml() {
    const w = weakestTopic();
    if (!w) return "";
    const left = freeLeft(w.slug);
    if (left !== null && left <= 0) return "";                 // free demo used up in that subject
    const n = left === null ? 10 : Math.min(10, left);
    return `<section class="glass drill-card fade-up" aria-label="Smart drill"><div class="row">
      <div class="drill-icon">${OA.icon("Sparkles", 22)}</div>
      <div><p class="h3" style="font-size:1rem">Smart drill: ${OA.esc(w.topic)}</p>
      <p class="small muted">${OA.esc(w.label)}, your weakest topic at ${w.pct}% correct. ${n} focused questions.</p></div></div>
      <button type="button" class="btn btn-accent" style="background:${OA.cfg.violet || "#7C3AED"}" data-action="drill" data-slug="${w.slug}" data-topic="${OA.esc(w.topic)}" data-n="${n}" ${state.loading ? "disabled" : ""}>${OA.icon("Play", 16)} Drill it</button></section>`;
  }

  function modesHtml() {
    const cards = MODES.map((m) => {
      const on = state.mode === m.id;
      const c = m.id === "jamb" ? JAMB : m.id === "waec" ? WAEC : accentNow();
      const lock = !isActivated() && m.id === "jamb" ? `<span class="lock-badge">${OA.icon("Lock", 11)} FULL ACCESS</span>` : "";
      return `<button type="button" role="radio" aria-checked="${on}" class="glass mode-card${on ? " on" : ""}" style="--c:${c}" data-mode="${m.id}">
        ${lock}<div class="mode-icon" style="background:${m.id === "topic" ? "#334155" : c}">${OA.icon(m.icon, 22)}</div>
        <p class="h3" style="margin-top:1rem">${m.title}</p><p class="small muted mt-1">${m.sub}</p></button>`;
    }).join("");
    return `<section class="mt-10" aria-label="Exam mode"><h2 class="h2">Choose how to practise</h2><div class="mode-grid mt-4" role="radiogroup">${cards}</div></section>`;
  }

  function builderHtml() {
    const jamb = state.mode === "jamb";
    const bodyChips = state.mode === "topic"
      ? `<fieldset><legend>Exam body</legend><div class="row gap-2">${["utme", "waec"].map((t) => chip(t === "utme" ? "JAMB" : "WAEC", state.examType === t, `data-type="${t}" style="${state.examType === t ? "background:" + (t === "utme" ? JAMB : WAEC) : ""}"`)).join("")}</div></fieldset>` : "";
    const subjectChips = (jamb ? `<span class="chip on">Use of English</span>` : "") + OA.SUBJECTS.filter((s) => !jamb || s.slug !== "english").map((s) => {
      const on = jamb ? state.picked.includes(s.slug) : state.single === s.slug;
      const left = !jamb ? freeLeft(s.slug) : null;
      return `<button type="button" class="chip${on ? " on" : ""}" aria-pressed="${on}" data-subject="${s.slug}">${OA.esc(s.label)}${left !== null ? ` <span class="chip-note">${left} free</span>` : ""}</button>`;
    }).join("");
    const topicInputs = jamb ? "" : `
      <label class="label">Syllabus topic
        <input class="input" list="topics" id="topic-input" value="${OA.esc(state.topic)}" placeholder="All topics">
        <datalist id="topics">${(OA.TOPICS[state.single] || []).map((t) => `<option value="${OA.esc(t)}"></option>`).join("")}</datalist></label>
      <label class="label">Number of questions
        <select class="select" id="count-select">${countOptions().map((n) => `<option value="${n}" ${n === state.count ? "selected" : ""}>${n} questions</option>`).join("")}</select></label>`;
    return `<div class="stack" style="gap:1.5rem">${bodyChips}
      <fieldset><legend>${jamb ? `Subjects (Use of English plus 3 more, ${state.picked.length}/3 chosen)` : "Subject"}</legend><div class="row wrap gap-2">${subjectChips}</div></fieldset>
      <div class="field-grid">
        <label class="label">Exam year
          <select class="select" id="year-select"><option value="">Any year (1988 to 2025)</option>${OA.YEARS.map((y) => `<option ${String(y) === state.year ? "selected" : ""}>${y}</option>`).join("")}</select></label>
        ${topicInputs}</div></div>`;
  }

  // The tinted panel on the right ("Your exam" + the Start button). Drawn separately so typing never loses focus.
  function summaryHtml() {
    const jamb = state.mode === "jamb", subjects = subjectsNow();
    const locked = !isActivated() && jamb;
    const left = !isActivated() && !jamb ? freeLeft(state.single) : null;
    const demoOver = left !== null && left <= 0;
    const ready = jamb ? state.picked.length === 3 : true;
    const err = state.error ? `<div role="alert" class="alert alert-error mb-3">${OA.esc(state.error.text)}${state.error.upgrade ? ` <a href="/billing" class="bold" style="text-decoration:underline">Activate once for ${OA.naira(OA.cfg.price)}</a>` : ""}</div>` : "";
    let action;
    if (locked) action = `<a href="/billing" class="btn btn-accent btn-block">${OA.icon("Lock", 18)} Activate to unlock the JAMB mock</a>`;
    else if (demoOver) action = `<a href="/billing" class="btn btn-accent btn-block">${OA.icon("Lock", 18)} Free questions used up. Activate to continue</a>`;
    else action = `<button type="button" class="btn btn-accent btn-block" data-action="start" ${!ready || state.loading ? "disabled" : ""}>${state.loading ? OA.icon("Loader2", 18, "spin") + " Loading questions" : OA.icon("Play", 18) + " Start exam"}</button>`;
    const n = jamb ? totalQuestions() : state.count;
    return `<div><p class="h3" style="font-size:1.125rem">Your exam</p>
      <ul class="summary-list small">
        <li>${examTypeNow() === "utme" ? "JAMB UTME" : "WAEC WASSCE"}</li>
        <li>${subjects.map(OA.subjectLabel).map(OA.esc).join(", ")}</li>
        <li>${n} questions in ${Math.round(durationSec() / 60)} minutes</li>
        <li>${state.year ? "Year " + state.year : "Questions from any year"}${state.topic && !jamb ? ", " + OA.esc(state.topic) : ""}</li></ul>
      <p class="xs muted mt-3">Shortcuts in the exam: ${OA.LETTERS.join(" ")} to answer, N and P to move, F to flag, S to submit.</p>
      ${left !== null ? `<p class="free-note xs">Free demo: ${left} of ${OA.cfg.freePerSubject} free ${OA.esc(OA.subjectLabel(state.single))} questions left.</p>` : ""}</div>
      <div class="mt-5">${err}${action}${!ready && !locked ? `<p class="xs muted center mt-2">Pick 3 more subjects to start the mock.</p>` : ""}</div>`;
  }

  function render() {
    clampCount();
    app.style.setProperty("--accent", accentNow());
    app.innerHTML = `
      ${headerHtml()}
      <section class="mt-10"><h1 class="h1 h1-xl">Practise the exam,<br>not the network.</h1>
        <p class="muted mt-3" style="max-width:36rem">Timed JAMB and WAEC tests that keep running if your data drops. Answers save on your device, and results sync when you reconnect.</p></section>
      ${demoBannerHtml() ? `<div class="mt-6">${demoBannerHtml()}</div>` : ""}
      ${resumeHtml() ? `<div class="mt-6">${resumeHtml()}</div>` : ""}
      <div class="mt-8">${progressHtml()}</div>
      ${drillHtml() ? `<div class="mt-4">${drillHtml()}</div>` : ""}
      ${modesHtml()}
      <section class="glass builder mt-6" aria-label="Exam builder"><h2 class="h2">Build your exam</h2>
        <div class="builder-grid mt-5"><div>${builderHtml()}</div><div class="summary" id="summary">${summaryHtml()}</div></div></section>`;
  }
  function paintSummary() {
    const box = document.getElementById("summary");
    if (box) box.innerHTML = summaryHtml();
  }

  /* ------------------------------ starting an exam ------------------------------ */
  async function start(plan) {
    plan = plan || { mode: state.mode, type: examTypeNow(), subjects: subjectsNow(), topic: state.mode === "jamb" ? "" : state.topic, year: state.year, count: state.count };
    state.error = null;
    if (!navigator.onLine) {
      state.error = { text: "You're offline. Connect once to download the questions, then the whole exam works without a network." };
      paintSummary(); return;
    }
    state.loading = true; render();
    try {
      // Download the questions for every subject at the same time.
      const batches = await Promise.all(plan.subjects.map(async (subject) => {
        const n = plan.mode === "jamb" ? (subject === "english" ? 60 : 40) : plan.count;
        const q = new URLSearchParams({ examType: plan.type, subject: subject, limit: String(n), mode: plan.mode });
        if (plan.year) q.set("year", plan.year);
        if (plan.topic) q.set("topic", plan.topic);
        const res = await OA.api("/api/questions?" + q);
        if (res.status === 401) { window.location.href = "/login"; throw new Error("Please sign in again."); }
        if (!res.ok) { const e = new Error(res.data.error || "Could not load questions"); e.code = res.data.code; throw e; }
        return res.data;
      }));
      const questions = batches.flatMap((b) => b.questions);
      if (!questions.length) throw new Error("No questions matched. Try another year or topic.");
      const dur = plan.mode === "jamb" ? 7200 : questions.length * 60;
      const session = {
        id: OA.newId(), mode: plan.mode, examType: plan.type, subjects: plan.subjects, questions: questions, answers: {}, flagged: {}, current: 0,
        startedAt: Date.now(), endsAt: Date.now() + dur * 1000, remaining: dur, durationSec: dur,
        source: batches.some((b) => b.source === "mock") ? "mock" : "aloc",
      };
      await OA.db.set("session", session);        // saved on the device, so the exam works offline
      window.location.href = "/exam";
    } catch (err) {
      state.error = { text: err.message || "Something went wrong. Try again.", upgrade: err.code === "activation_required" || err.code === "free_limit" };
      state.loading = false;
      OA.loadMe().then((me) => { if (me) { state.me = me; render(); } });   // refresh the "free questions left" numbers
      render();
    }
  }

  /* ------------------------------ clicks and typing ------------------------------ */
  OA.on(app, "click", "[data-mode]", (e, el) => {
    state.mode = el.dataset.mode; state.error = null;
    state.count = state.mode === "topic" ? 20 : 40;
    if (state.mode === "waec") state.examType = "waec";
    render();
  });
  OA.on(app, "click", "[data-type]", (e, el) => { state.examType = el.dataset.type; render(); });
  OA.on(app, "click", "[data-subject]", (e, el) => {
    const slug = el.dataset.subject;
    if (state.mode === "jamb") {
      if (state.picked.includes(slug)) state.picked = state.picked.filter((x) => x !== slug);
      else if (state.picked.length < 3) state.picked = state.picked.concat(slug);
    } else state.single = slug;
    render();
  });
  OA.on(app, "click", "[data-action]", (e, el) => {
    const action = el.dataset.action;
    if (action === "start") start();
    else if (action === "resume") window.location.href = "/exam";
    else if (action === "logout") OA.logout();
    else if (action === "drill") start({ mode: "topic", type: "utme", subjects: [el.dataset.slug], topic: el.dataset.topic, count: Number(el.dataset.n) || 10 });
  });
  app.addEventListener("change", (e) => {
    if (e.target.id === "year-select") { state.year = e.target.value; paintSummary(); }
    if (e.target.id === "count-select") { state.count = Number(e.target.value); paintSummary(); }
  });
  app.addEventListener("input", (e) => {
    if (e.target.id === "topic-input") { state.topic = e.target.value; paintSummary(); }   // no full redraw: keeps the cursor in the box
  });

  /* ------------------------------ start up ------------------------------ */
  OA.onOnline((online) => { state.online = online; if (app.querySelector(".dash-header")) render(); });
  render();
  OA.db.get("results").then((r) => { state.results = r || []; render(); });
  OA.db.get("session").then((s) => { state.active = s || null; render(); });
  OA.loadMe().then((me) => { state.me = me; if (me && !me.isActivated) state.count = Math.min(state.count, 10); render(); });
  if (navigator.onLine) {
    fetch("/api/results").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { state.remote = j.results; render(); } }).catch(() => {});
  }
})();
