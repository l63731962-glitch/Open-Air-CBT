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
    { id: "neco", title: "NECO subject practice", sub: "Real NECO past questions only. One subject, any year from 2000, with a grade", icon: "FileText" },
    { id: "topic", title: "Topic drill", sub: "Short, targeted sets on a single syllabus topic", icon: "Target" },
  ];

  const state = {
    me: null,                       // the signed-in student (from /api/me)
    online: navigator.onLine,
    mode: "jamb",                   // "jamb" | "waec" | "neco" | "topic"
    examType: "utme",               // only used in topic mode
    picked: ["mathematics", "physics", "chemistry"],   // the 3 JAMB subjects besides English
    single: "mathematics",          // the subject for waec / topic mode
    year: "", topic: "", count: 40,
    loading: false,
    error: null,                    // { text, upgrade }
    results: [],                    // finished tests stored on this device
    remote: [],                     // summaries of tests finished on other devices
    active: null,                   // an unfinished exam saved on this device
    weak: [],                       // the student's weakest topics, from the server (/api/weak-topics)
    board: null,                    // this week's JAMB Top 10 (/api/leaderboard)
    packs: {}, packBusy: {}, packNote: null,   // offline subject packs saved on this device
    useOffline: false,              // the "Offline Pack Mode" switch
  };
  try { state.useOffline = localStorage.getItem("oa_offline_mode") === "1"; } catch { /* blocked */ }

  /* ------------------------------ small calculations ------------------------------ */
  // Extra facts about a subject from services/syllabus.py: is it in JAMB/WAEC, and is it AI practice only (no past papers by year)?
  const meta = (slug) => ((window.OA_CATALOG && window.OA_CATALOG.subjects) || []).find((s) => s.slug === slug) || {};
  const inExam = (slug, exam) => (meta(slug).exams || ["jamb", "waec"]).includes(exam) && (exam !== "jamb" || meta(slug).jamb !== 0);
  const aiOnlyNow = () => (examTypeNow() === "neco" ? [] : subjectsNow().filter((s) => meta(s).aiOnly));
  // NECO is real past questions only, so subjects that only have AI practice questions are not offered for NECO.
  const offered = (slug) => inExam(slug, examTypeNow() === "utme" ? "jamb" : "waec") && !(examTypeNow() === "neco" && meta(slug).aiOnly);
  // Until /api/me answers we assume "activated" so the page does not flash locked boxes; the server enforces the real rule.
  const isActivated = () => (state.me ? state.me.isActivated : true);
  const examTypeNow = () => (state.mode === "jamb" ? "utme" : state.mode === "waec" ? "waec" : state.mode === "neco" ? "neco" : state.examType);
  const accentNow = () => OA.examColor(examTypeNow());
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
      if (isActivated()) plan = `<span class="plan-pill">${OA.icon("Crown", 14)} ${me.isAdmin ? "Owner" : me.isPro ? "Pro" : "Activated"}</span>`;
      else plan = `<a href="/billing" class="btn btn-accent btn-sm">${OA.icon("Crown", 15)} Activate ${OA.naira(OA.cfg.price)} once</a>`;
    }
    return `<header class="dash-header">
      <a href="/" class="brand"><div class="brand-mark" role="img" aria-label="TOKLAK logo"></div><span class="brand-name">TOKLAK <span class="brand-cbt">CBT</span></span></a>
      <div class="row wrap gap-2">
        ${state.online ? "" : `<span class="offline-pill">${OA.icon("WifiOff", 14)} Offline</span>`}
        ${plan}
        ${me ? `<a href="/my-results" class="btn btn-ghost btn-sm" title="Every test you have finished">${OA.icon("History", 16)} My results</a>` : ""}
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
        <div class="grow"><div class="row between"><p class="h3" style="font-size:1rem">Recent performance</p>${all.length ? `<a href="/my-results" class="small semibold" style="color:var(--accent,#2563eb)">See all</a>` : ""}</div>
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

  // Smart Weakness Drill: the bottom 3 topics (needs at least 3 answered questions per topic). Falls back to the on-device guess.
  function weakHtml() {
    if (!state.weak.length) return drillHtml();
    const rows = state.weak.map((w) => {
      const left = freeLeft(w.subject);
      const n = left === null ? 10 : Math.min(10, left);
      const color = w.accuracy >= 60 ? "#059669" : w.accuracy >= 40 ? "#F59E0B" : "#DC2626";
      const action = left !== null && left <= 0
        ? `<a href="/billing" class="btn btn-ghost btn-sm">${OA.icon("Lock", 14)} Activate to drill</a>`
        : `<button type="button" class="btn btn-accent btn-sm weak-btn" style="background:${OA.cfg.violet || "#7C3AED"}" data-action="drill" data-slug="${OA.esc(w.subject)}" data-topic="${OA.esc(w.topic)}" data-n="${n}" ${state.loading ? "disabled" : ""}>${OA.icon("Target", 15)} Fix This Weakness (${n}-Question Drill)</button>`;
      return `<li class="weak-row"><div class="weak-info">
          <div class="row between small"><span class="semibold">${OA.esc(w.topic)} <span class="faint">(${OA.esc(w.label)})</span></span><span class="mono">${w.accuracy}% (${w.correct}/${w.attempts})</span></div>
          <div class="progress mt-1"><i style="width:${w.accuracy}%;background:${color}"></i></div></div>${action}</li>`;
    }).join("");
    return `<section class="glass weak-card fade-up" aria-label="Smart weakness drill">
      <div class="row"><div class="drill-icon">${OA.icon("Sparkles", 22)}</div>
        <div><p class="h3" style="font-size:1rem">Smart Weakness Drill</p><p class="small muted">Your weakest topics, worked out from every exam you have finished.</p></div></div>
      <ul class="weak-list">${rows}</ul></section>`;
  }

  // TOKLAK Pro: a shortcut for Pro students, a short offer for activated students who are not Pro yet.
  function proHtml() {
    const me = state.me;
    if (!me || !me.isActivated) return "";
    if (me.isPro) {
      return `<a href="/pro" class="glass drill-card fade-up" style="text-decoration:none" aria-label="TOKLAK Pro"><div class="row">
        <div class="drill-icon" style="background:#ede9fe;color:#6d28d9">${OA.icon("Target", 22)}</div>
        <div><p class="h3" style="font-size:1rem">TOKLAK Pro: your score target and today's plan</p>
        <p class="small muted">Predicted JAMB score, daily plan, Saturday National Mock and your parent's weekly report.</p></div></div>
        <span class="btn btn-accent btn-sm" style="background:#7c3aed">Open ${OA.icon("ChevronRight", 16)}</span></a>`;
    }
    return `<section class="glass drill-card fade-up" aria-label="TOKLAK Pro"><div class="row">
      <div class="drill-icon" style="background:#ede9fe;color:#6d28d9">${OA.icon("Sparkles", 22)}</div>
      <div><p class="h3" style="font-size:1rem">TOKLAK Pro: aim for your admission score</p>
      <p class="small muted">Course target, predicted JAMB score, daily plan, Saturday National Mock with prizes. If your score doesn't improve, next month is free.</p></div></div>
      <a href="/pro" class="btn btn-accent btn-sm" style="background:#7c3aed">${OA.naira(OA.cfg.proPrice || 2000)} / ${OA.cfg.proDays || 30} days</a></section>`;
  }

  function moreHtml() {
    return `<section class="mt-10" aria-label="More ways to practise"><h2 class="h2">More ways to practise</h2>
      <div class="more-grid mt-4">
        <a href="/battle" class="glass more-card"><div class="mode-icon" style="background:#7C3AED">${OA.icon("Swords", 22)}</div>
          <div><p class="h3">1v1 Speed Battle</p><p class="small muted mt-1">10 questions, 3 minutes. Challenge a friend with a link on WhatsApp.</p></div></a>
        <a href="/theory-grader" class="glass more-card"><div class="mode-icon" style="background:#0284C7">${OA.icon("FileText", 22)}</div>
          <div><p class="h3">WAEC Theory Grader</p><p class="small muted mt-1">Type your answer or photograph your notebook and get marks, a breakdown and a model answer.</p></div></a>
      </div></section>`;
  }

  function boardHtml() {
    const b = state.board;
    if (!b) return "";
    const rows = b.top.map((r) => `<li class="board-row${r.isYou ? " is-you" : ""}"><span class="board-rank">${r.rank}</span>
        <span class="board-name">${OA.esc(r.name)}${r.isYou ? " (you)" : ""}</span><span class="mono semibold">${r.score}/400</span><span class="xs faint hide-sm">${OA.formatTime(r.seconds)}</span></li>`).join("");
    return `<section class="glass board-card mt-6" aria-label="Weekly JAMB leaderboard">
      <div class="row between wrap gap-2"><div class="row"><div class="drill-icon" style="background:#fef3c7;color:#b45309">${OA.icon("Trophy", 22)}</div>
        <div><h2 class="h3" style="font-size:1.125rem">Weekly JAMB Top 10</h2><p class="small muted">Best JAMB mock score this week. A new week starts every Monday.</p></div></div>
        <label class="board-name-field xs muted">Your name on the board<input class="input" id="name-input" maxlength="20" value="${OA.esc(OA.getName())}" placeholder="e.g. Chidera M"></label></div>
      ${rows ? `<ol class="board-list mt-4">${rows}</ol>` : `<p class="small muted mt-4">No scores yet this week. Finish a JAMB mock to take the first place.</p>`}</section>`;
  }

  function packsHtml() {
    if (!state.me) return "";
    if (!isActivated()) {
      return `<section class="glass packs-card mt-6" aria-label="Offline packs"><div class="row between wrap gap-3"><div>
        <h2 class="h3" style="font-size:1.125rem">Offline packs</h2>
        <p class="small muted mt-1">Download 200+ questions per subject once and practise with no data or network at all.</p></div>
        <a href="/billing" class="btn btn-accent btn-sm">${OA.icon("Lock", 14)} Activate to unlock</a></div></section>`;
    }
    const rows = OA.SUBJECTS.map((sub) => {
      const p = state.packs[sub.slug], busy = state.packBusy[sub.slug];
      const badge = p ? (p.version >= 2 ? `<span class="pill pill-green">${OA.icon("Check", 12)} Downloaded \u2022 Ready Offline</span>` : `<span class="pill pill-slate">Older pack \u2022 tap Update for the real exam mix</span>`) : `<span class="pill pill-slate">Not downloaded</span>`;
      const meta = p ? `<span class="xs faint">${p.count} questions${p.source === "mock" ? " (sample)" : ""}</span>` : "";
      let actions;
      if (busy) actions = `<span class="row gap-1 small muted">${OA.icon("Loader2", 16, "spin")} Downloading\u2026</span>`;
      else if (p) actions = `<button type="button" class="btn btn-ghost btn-sm" data-pack="download" data-slug="${sub.slug}">Update</button>
        <button type="button" class="btn btn-ghost btn-sm" data-pack="remove" data-slug="${sub.slug}" aria-label="Remove ${OA.esc(sub.label)} pack">${OA.icon("Trash2", 14)}</button>`;
      else actions = `<button type="button" class="btn btn-accent btn-sm" data-pack="download" data-slug="${sub.slug}" ${state.online ? "" : "disabled"}>${OA.icon("Download", 14)} Download</button>`;
      return `<li class="pack-row"><div class="pack-name"><span class="semibold">${OA.esc(sub.label)}</span>${meta}</div>${badge}<div class="pack-actions">${actions}</div></li>`;
    }).join("");
    const note = state.packNote ? `<p role="alert" class="alert alert-error mt-3">${OA.esc(OA.subjectLabel(state.packNote.slug))}: ${OA.esc(state.packNote.text)}</p>` : "";
    return `<section class="glass packs-card mt-6" aria-label="Offline packs">
      <h2 class="h3" style="font-size:1.125rem">Offline packs</h2>
      <p class="small muted mt-1">Download a subject once while you have data. Then turn on Offline Pack Mode in the exam builder to take timed tests with no network. Results sync when you reconnect.</p>
      ${note}<ul class="pack-list mt-3">${rows}</ul></section>`;
  }

  function modesHtml() {
    const cards = MODES.map((m) => {
      const on = state.mode === m.id;
      const c = m.id === "jamb" ? JAMB : m.id === "waec" ? WAEC : m.id === "neco" ? OA.NECO : accentNow();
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
      ? `<fieldset><legend>Exam body</legend><div class="row gap-2">${["utme", "waec", "neco"].map((t) => chip(t === "utme" ? "JAMB" : t.toUpperCase(), state.examType === t, `data-type="${t}" style="${state.examType === t ? "background:" + OA.examColor(t) : ""}"`)).join("")}</div></fieldset>` : "";
    const subjectChips = (jamb ? `<span class="chip on">Use of English</span>` : "") + OA.SUBJECTS.filter((s) => (!jamb || s.slug !== "english") && offered(s.slug)).map((s) => {
      const on = jamb ? state.picked.includes(s.slug) : state.single === s.slug;
      const left = !jamb ? freeLeft(s.slug) : null;
      const ai = meta(s.slug).aiOnly && examTypeNow() !== "neco" ? ` <span class="chip-note" title="No past papers yet: AI practice questions written to the syllabus">AI</span>` : "";
      return `<button type="button" class="chip${on ? " on" : ""}" aria-pressed="${on}" data-subject="${s.slug}">${OA.esc(s.label)}${ai}${left !== null ? ` <span class="chip-note">${left} free</span>` : ""}</button>`;
    }).join("");
    const noYears = aiOnlyNow();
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
          <select class="select" id="year-select" ${noYears.length ? "disabled" : ""}><option value="">${noYears.length ? "Any year" : examTypeNow() === "neco" ? "Any year (2000 to 2025)" : "Any year (1988 to 2025)"}</option>${noYears.length ? "" : (examTypeNow() === "neco" ? OA.NECO_YEARS : OA.YEARS).map((y) => `<option ${String(y) === state.year ? "selected" : ""}>${y}</option>`).join("")}</select>
          ${noYears.length ? `<span class="xs muted">${noYears.map(OA.subjectLabel).map(OA.esc).join(", ")}: no past papers by year yet, so these are AI practice questions written to the syllabus.</span>` : ""}</label>
        ${topicInputs}</div></div>`;
  }

  // "Offline Pack Mode": build the exam from packs saved on this device (switches itself on when there is no network).
  const offlineNow = () => !navigator.onLine || state.useOffline;
  function offlineSwitchHtml() {
    if (!isActivated() || (!Object.keys(state.packs).length && state.online)) return "";
    const forced = !state.online;
    return `<label class="offline-switch"><input type="checkbox" id="offline-mode" ${offlineNow() ? "checked" : ""} ${forced ? "disabled" : ""}>
      <span><b>Offline Pack Mode</b><br><span class="xs muted">${forced ? "You're offline, so your downloaded packs are used." : "Build this exam from your downloaded packs. No data used."}</span></span></label>`;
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
        <li>${examTypeNow() === "utme" ? "JAMB UTME" : examTypeNow() === "neco" ? "NECO SSCE (real past questions only)" : "WAEC WASSCE"}</li>
        <li>${subjects.map(OA.subjectLabel).map(OA.esc).join(", ")}</li>
        <li>${n} questions in ${Math.round(durationSec() / 60)} minutes</li>
        <li>${state.year ? "Year " + state.year : "Questions from any year"}${state.topic && !jamb ? ", " + OA.esc(state.topic) : ""}</li></ul>
      <p class="xs muted mt-3">Shortcuts in the exam: ${OA.LETTERS.join(" ")} to answer, N and P to move, F to flag, S to submit, R to close the submit box.</p>
      ${offlineSwitchHtml()}
      ${left !== null ? `<p class="free-note xs">Free demo: ${left} of ${OA.cfg.freePerSubject} free ${OA.esc(OA.subjectLabel(state.single))} questions left.</p>` : ""}</div>
      <div class="mt-5">${err}${action}${!ready && !locked ? `<p class="xs muted center mt-2">Pick 3 more subjects to start the mock.</p>` : ""}</div>`;
  }

  function render() {
    clampCount();
    if (aiOnlyNow().length) state.year = "";                // no past papers by year for AI-practice-only subjects
    if (examTypeNow() === "neco" && state.year && Number(state.year) < 2000) state.year = "";
    if (state.mode === "jamb") state.picked = state.picked.filter((s) => inExam(s, "jamb"));
    else if (!offered(state.single)) state.single = "mathematics";
    app.style.setProperty("--accent", accentNow());
    app.innerHTML = `
      ${headerHtml()}
      <section class="mt-10"><h1 class="h1 h1-xl">Practise the exam,<br>not the network.</h1>
        <p class="muted mt-3" style="max-width:36rem">Timed JAMB and WAEC tests that keep running if your data drops. Answers save on your device, and results sync when you reconnect.</p></section>
      ${demoBannerHtml() ? `<div class="mt-6">${demoBannerHtml()}</div>` : ""}
      ${resumeHtml() ? `<div class="mt-6">${resumeHtml()}</div>` : ""}
      <div class="mt-8">${progressHtml()}</div>
      ${proHtml() ? `<div class="mt-4">${proHtml()}</div>` : ""}
      ${weakHtml() ? `<div class="mt-4">${weakHtml()}</div>` : ""}
      ${modesHtml()}
      <section class="glass builder mt-6" aria-label="Exam builder"><h2 class="h2">Build your exam</h2>
        <div class="builder-grid mt-5"><div>${builderHtml()}</div><div class="summary" id="summary">${summaryHtml()}</div></div></section>
      ${moreHtml()}
      ${boardHtml()}
      <div id="packs-box">${packsHtml()}</div>`;
  }
  function paintPacks() {
    const box = document.getElementById("packs-box");
    if (box) box.innerHTML = packsHtml(); else render();
  }
  function paintSummary() {
    const box = document.getElementById("summary");
    if (box) box.innerHTML = summaryHtml();
  }

  /* ------------------------------ starting an exam ------------------------------ */
  async function start(plan) {
    plan = plan || { mode: state.mode, type: examTypeNow(), subjects: subjectsNow(), topic: state.mode === "jamb" ? "" : state.topic, year: state.year, count: state.count };
    state.error = null;
    if (offlineNow()) return startOffline(plan);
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

  // Builds a randomised exam from the packs saved on this device. Nothing here needs the network.
  async function startOffline(plan) {
    if (plan.type === "neco") {                             // offline packs hold JAMB/WAEC-shaped papers: NECO must come straight from the NECO bank
      state.error = { text: "NECO practice needs a connection (it uses real NECO past questions only). Turn off Offline Pack Mode or connect to the internet." };
      paintSummary(); return;
    }
    if (!isActivated()) {
      state.error = navigator.onLine ? { text: "Offline packs come with activation.", upgrade: true }
        : { text: "You're offline. Connect once to download the questions, then the whole exam works without a network." };
      paintSummary(); return;
    }
    const jamb = plan.mode === "jamb";
    state.loading = true; render();
    try {
      const built = await OA.offline.buildQuestions({ subjects: plan.subjects, perSubject: (slug) => (jamb ? (slug === "english" ? 60 : 40) : plan.count), topic: jamb ? "" : plan.topic, year: plan.year });
      if (built.missing.length) throw new Error("Download the " + built.missing.map(OA.subjectLabel).join(", ") + " pack" + (built.missing.length > 1 ? "s" : "") + " first (see Offline packs below), then try again.");
      if (!built.questions.length) throw new Error("Your downloaded packs have no questions for this choice. Try another subject.");
      const dur = jamb ? 7200 : built.questions.length * 60;
      await OA.db.set("session", {
        id: OA.newId(), mode: plan.mode, examType: plan.type, subjects: plan.subjects, questions: built.questions, answers: {}, flagged: {}, current: 0,
        startedAt: Date.now(), endsAt: Date.now() + dur * 1000, remaining: dur, durationSec: dur, source: "offline",
      });
      window.location.href = "/exam";
    } catch (err) {
      state.error = { text: err.message || "Could not build the exam from your packs." };
      state.loading = false; render();
    }
  }

  async function downloadPack(slug) {
    state.packBusy[slug] = true; state.packNote = null; paintPacks();
    try { state.packs[slug] = await OA.offline.download(slug); }
    catch (err) { state.packNote = { slug: slug, text: err.message }; }
    delete state.packBusy[slug];
    paintPacks(); paintSummary();
  }

  /* ------------------------------ clicks and typing ------------------------------ */
  OA.on(app, "click", "[data-mode]", (e, el) => {
    state.mode = el.dataset.mode; state.error = null;
    state.count = state.mode === "topic" ? 20 : 40;
    if (state.mode === "waec") state.examType = "waec";
    if (state.mode === "neco") state.examType = "neco";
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
  OA.on(app, "click", "[data-pack]", async (e, el) => {
    const slug = el.dataset.slug;
    if (el.dataset.pack === "download") downloadPack(slug);
    else if (el.dataset.pack === "remove") { await OA.offline.remove(slug); delete state.packs[slug]; paintPacks(); paintSummary(); }
  });
  app.addEventListener("change", (e) => {
    if (e.target.id === "offline-mode") {
      state.useOffline = e.target.checked;
      try { localStorage.setItem("oa_offline_mode", state.useOffline ? "1" : "0"); } catch { /* blocked */ }
      state.error = null; paintSummary();
    }
    if (e.target.id === "name-input") OA.setName(e.target.value);
    if (e.target.id === "year-select") { state.year = e.target.value; paintSummary(); }
    if (e.target.id === "count-select") { state.count = Number(e.target.value); paintSummary(); }
  });
  app.addEventListener("input", (e) => {
    if (e.target.id === "topic-input") { state.topic = e.target.value; paintSummary(); }   // no full redraw: keeps the cursor in the box
  });

  /* ------------------------------ start up ------------------------------ */
  OA.onOnline((online) => { state.online = online; if (app.querySelector(".dash-header")) render(); if (online) { loadWeak(); loadBoard(); } });
  render();
  OA.db.get("results").then((r) => { state.results = r || []; render(); });
  OA.db.get("session").then((s) => { state.active = s || null; render(); });
  OA.loadMe().then((me) => { state.me = me; if (me && !me.isActivated) state.count = Math.min(state.count, 10); render(); if (me) startFromLink(); });

  // Links from the TOKLAK Pro plan: /?go=topic&subject=..&topic=..&n=10, /?go=subject&subject=..&n=20, /?go=jamb&s=..&s=..&s=..
  function startFromLink() {
    const p = new URLSearchParams(window.location.search), go = p.get("go");
    if (!go) return;
    history.replaceState(null, "", "/");                    // so a reload does not start it again
    const subject = (p.get("subject") || "").toLowerCase(), n = Math.min(Math.max(Number(p.get("n")) || 10, 5), 60);
    if (go === "topic" && subject) start({ mode: "topic", type: "utme", subjects: [subject], topic: p.get("topic") || "", year: "", count: n });
    else if (go === "subject" && subject) start({ mode: "topic", type: "utme", subjects: [subject], topic: "", year: "", count: n });
    else if (go === "jamb") {
      const picked = p.getAll("s").filter((s) => inExam(s, "jamb")).slice(0, 3);
      if (picked.length === 3) { state.mode = "jamb"; state.picked = picked; start({ mode: "jamb", type: "utme", subjects: ["english"].concat(picked), topic: "", year: "", count: 40 }); }
    }
  }
  async function loadWeak() {
    if (!navigator.onLine) return;
    const res = await OA.api("/api/weak-topics").catch(() => null);
    if (res && res.ok) { state.weak = res.data.topics || []; render(); }
  }
  async function loadBoard() {
    if (!navigator.onLine) return;
    const res = await OA.api("/api/leaderboard").catch(() => null);
    if (res && res.ok) { state.board = res.data; render(); }
  }
  OA.offline.list().then((list) => { state.packs = Object.fromEntries(list.map((p) => [p.subject, p])); render(); });
  loadWeak(); loadBoard();
  window.addEventListener("oa-synced", loadWeak);
  if (navigator.onLine) {
    fetch("/api/results").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { state.remote = j.results; render(); } }).catch(() => {});
  }
})();
