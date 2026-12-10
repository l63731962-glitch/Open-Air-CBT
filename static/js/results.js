/* =====================================================================
   Results screen: score, topic accuracy, and a review of every question.
   OA.renderResults(element, id) draws it. It is used by:
     * /results?id=...   (this file starts it automatically, see the bottom)
     * /exam             (exam.js calls it right after submitting)
   The finished test is read from this device (IndexedDB), so it works offline.
   ===================================================================== */
(function () {
  "use strict";

  /* A test taken on another phone: the server has the score, subjects and topics (not the questions). */
  async function renderSummary(root, id) {
    root.innerHTML = `<main class="results-empty"><div><p class="muted">Loading this result…</p></div></main>`;
    let res = null;
    try { res = await OA.api("/api/results/" + encodeURIComponent(id)); } catch { res = null; }
    if (!res || !res.ok) {
      root.innerHTML = `<main class="results-empty"><div><p class="display bold" style="font-size:1.5rem">${res ? "Result not found" : "You are offline"}</p>
        <p class="muted mt-2">${res ? "This test is not saved on this phone or on your account." : "Connect to the internet to open a test taken on another device."}</p>
        <a href="/my-results" class="btn btn-accent mt-4">My results</a></div></main>`;
      return;
    }
    const r = res.data, jamb = r.mode === "jamb" || r.mode === "national";
    const accent = OA.examColor(r.examType);
    root.style.setProperty("--accent", accent);
    const name = r.mode === "national" ? "Saturday National Mock" : jamb ? "JAMB UTME mock" : r.mode === "topic" ? `Topic drill (${OA.examName(r.examType)})` : r.examType === "neco" ? "NECO practice" : "WAEC practice";
    const subs = (r.subjects || []).map((x) => `<li class="row between" style="padding:.55rem 0;border-bottom:1px solid var(--track)">
      <span>${OA.esc(OA.subjectLabel(x.subject))}</span><b>${x.correct}/${x.total} · ${Math.round(x.score)}${jamb ? "/100" : "%"}</b></li>`).join("");
    const topics = Object.entries(r.topics || {}).map(([k, v]) => { const [s, t] = k.split("::"); return { s, t, c: v.correct, n: v.total, pct: v.total ? (v.correct / v.total) * 100 : 0 }; })
      .filter((x) => x.t && x.t !== "General").sort((a, b) => a.pct - b.pct).slice(0, 8);
    const when = new Date(r.finishedAt);
    root.innerHTML = `<main class="container container-lg" style="padding-bottom:4rem">
      <header class="row between wrap gap-2 pt-6"><a href="/my-results" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} My results</a>${OA.themeButton()}</header>
      <section class="glass mt-6" style="padding:1.5rem"><p class="small muted">${OA.esc(name)} · ${when.toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        <p class="display extrabold mt-2" style="font-size:3rem;color:${accent}">${jamb ? r.total + "/400" : Math.round(r.percent) + "%"}</p>
        <p class="muted">${jamb ? Math.round(r.percent) + "%" : (r.subjects || []).reduce((a, x) => a + (x.correct || 0), 0) + " of " + (r.subjects || []).reduce((a, x) => a + (x.total || 0), 0) + " correct"}${!jamb && (r.examType === "waec" || r.examType === "neco") ? ` · Estimated grade <b>${OA.waecGrade(r.percent)}</b>` : ""} · Time used ${OA.formatTime(r.durationUsed || 0)}</p>
        <ul class="mt-4" style="list-style:none;padding:0;margin:1rem 0 0">${subs}</ul></section>
      ${topics.length ? `<section class="glass mt-4" style="padding:1.5rem"><p class="h3">Topics, weakest first</p><ul style="list-style:none;padding:0;margin:.75rem 0 0">${topics.map((x) =>
        `<li class="row between" style="padding:.45rem 0"><span>${OA.esc(x.t)} <span class="xs faint">${OA.esc(x.s)}</span></span><b>${x.c}/${x.n}</b></li>`).join("")}</ul></section>` : ""}
      <p class="small muted mt-4">${OA.icon("Smartphone", 14)} This test was taken on another phone or browser. Its question-by-question review is kept there; open TOKLAK CBT on that device to see every question again.</p>
    </main>`;
  }

  OA.renderResults = async function (root, id) {
    const all = (await OA.db.get("results")) || [];
    const r = id ? all.find((x) => x.id === id) || null : all[0] || null;   // never show a different test than the one asked for
    window.scrollTo(0, 0);
    if (!r && id) return renderSummary(root, id);

    if (!r) {
      root.innerHTML = `<main class="results-empty"><div><p class="display bold" style="font-size:1.5rem">No results yet</p>
        <a href="/" class="btn btn-accent mt-4">Start an exam</a></div></main>`;
      return;
    }

    const accent = OA.examColor(r.examType);
    const jamb = r.mode === "jamb" || r.mode === "national";
    // explain["<qid>|<mode>"]: "loading" | "offline" | "locked" | "unavailable" | "error" | { explanation, ... }
    // open[qid]: which explanation is showing under that question ("standard" | "simple" | "formula"), or nothing
    const ui = { filter: "all", explain: {}, open: {} };
    const EXPLAIN_MODES = [["standard", "Explain Answer", "Lightbulb"], ["simple", "Explain Like I'm 12", "Sparkles"], ["formula", "Show Formula/Steps", "Calculator"]];
    root.style.setProperty("--accent", accent);

    const isRight = (q) => r.answers[q.id] === q.answer;
    const counts = { all: r.questions.length, correct: r.questions.filter(isRight).length, flagged: Object.keys(r.flagged).length };
    counts.incorrect = counts.all - counts.correct;

    const topics = Object.entries(r.topics || {}).map(([k, v]) => ({ subject: k.split("::")[0], topic: k.split("::")[1], correct: v.correct, total: v.total, pct: (v.correct / v.total) * 100 }))
      .sort((a, b) => a.pct - b.pct);

    /* ---------- the top part: score + topics (drawn once) ---------- */
    const headline = r.percent >= 70 ? "Excellent work." : r.percent >= 50 ? "Solid effort. Keep going." : "Good start. Review and retry.";
    const top = `
      <header class="row between">
        ${new URLSearchParams(window.location.search).get("from") === "history" ? `<a href="/my-results" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} My results</a>` : `<a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>`}
        <a href="/my-results" class="btn btn-ghost">${OA.icon("History", 16)} All results</a>
        <div class="row gap-2">
          <span class="row gap-1 xs muted" id="sync-note">${r.synced ? OA.icon("Cloud", 16) + " Synced" : OA.icon("CloudOff", 16) + " Saved on device, will sync when online"}</span>
          ${OA.themeButton()}
        </div>
      </header>

      <section class="glass score-card fade-up">
        ${OA.ring({ value: r.percent, size: 190, stroke: 16, color: accent, inner: `<div><p class="display extrabold score-num">${r.total}</p><p class="small semibold faint">${jamb ? "out of " + r.max : "percent"}</p></div>` })}
        <div class="score-text">
          <p class="display extrabold" style="font-size:1.875rem">${headline}</p>
          <p class="muted mt-2">${counts.correct} of ${counts.all} correct in ${OA.formatTime(r.durationUsed)}.${!jamb && (r.examType === "waec" || r.examType === "neco") ? ` Estimated ${r.examType === "neco" ? "NECO" : "WAEC"} grade: <b>${OA.waecGrade(r.percent)}</b>.` : ""}</p>
          <div class="parent-share mt-4">
            <label class="xs muted">Your name on the message<input class="input" id="share-name" maxlength="20" value="${OA.esc(OA.getName())}" placeholder="Your name"></label>
            <button type="button" class="btn btn-accent" style="background:#16a34a" data-share-parent>${OA.icon("MessageCircle", 16)} Send Score to Parent on WhatsApp</button>
          </div>
          ${counts.incorrect > 0 ? `<button type="button" class="btn btn-accent mt-4" data-retry>${OA.icon("RotateCcw", 16)} Retry my ${counts.incorrect} mistake${counts.incorrect === 1 ? "" : "s"}</button>` : ""}
          ${jamb ? `<div class="row wrap gap-2 mt-4">${r.subjects.map((x) => `<span class="subject-score">${OA.esc(OA.subjectLabel(x.subject))} ${Math.round(x.score)}</span>`).join("")}</div>` : ""}
        </div>
      </section>

      <section class="glass mt-6" style="padding:1.5rem" aria-label="Topic accuracy">
        <h2 class="h2">Accuracy by topic</h2>
        <p class="small muted">Weakest topics first. Drill these next.</p>
        <ul class="stack mt-4" style="gap:.75rem">
          ${topics.map((t) => `<li><div class="row between small"><span class="semibold">${OA.esc(t.topic)} <span class="faint">(${OA.esc(t.subject)})</span></span><span class="mono">${t.correct}/${t.total}</span></div>
            <div class="progress mt-1"><i style="width:${t.pct}%;background:${t.pct >= 60 ? "#059669" : t.pct >= 40 ? "#F59E0B" : "#DC2626"}"></i></div></li>`).join("")}
        </ul>
      </section>

      <section class="mt-8" aria-label="Question review">
        <h2 class="h1">Review your answers</h2>
        <div class="row wrap gap-2 mt-3" role="tablist" id="filters"></div>
        <div class="stack mt-5" id="review" style="gap:1rem"></div>
      </section>`;
    root.innerHTML = `<main class="container container-md results-page">${top}</main>`;

    const filtersBox = OA.$("#filters", root), reviewBox = OA.$("#review", root);

    /* ---------- the filter buttons and the question list (redrawn when you click) ---------- */
    function filtersHtml() {
      return ["all", "correct", "incorrect", "flagged"].map((f) =>
        `<button type="button" role="tab" aria-selected="${ui.filter === f}" class="chip${ui.filter === f ? " on" : ""}" data-filter="${f}" style="text-transform:capitalize">${f} (${counts[f]})</button>`).join("");
    }

    function explainHtml(qid) {
      const mode = ui.open[qid];
      const st = mode && ui.explain[qid + "|" + mode];
      if (!st) return "";
      let inner = "";
      if (st === "loading") inner = `<p class="faint row gap-2">${OA.icon("Loader2", 16, "spin")} ${mode === "formula" ? "Working it out step by step" : mode === "simple" ? "Finding a simple way to say it" : "Thinking it through"}…</p>`;
      else if (st === "offline") inner = `<p class="alert alert-warn">You're offline. Reconnect and tap again to load this explanation.</p>`;
      else if (st === "unavailable") inner = `<p class="alert alert-warn">The AI tutor is not switched on yet. Please try again later.</p>`;
      else if (st === "error") inner = `<p class="alert alert-error">Couldn't load the explanation. Tap the button again to retry.</p>`;
      else if (st === "locked") inner = `<div class="alert-note row" style="align-items:flex-start;gap:.75rem">${OA.icon("Lock", 18)}
          <div><p class="bold">Explanations come with activation</p>
          <p>${OA.esc(OA.cfg.priceLine)}. Activate once and every answer gets a full explanation, a simple version and step-by-step workings. <a href="/billing" class="bold" style="text-decoration:underline">Activate now</a></p></div></div>`;
      else {
        inner = `<div class="explain-box">${OA.rich(st.explanation)}</div>
          ${st.commonMistake ? `<div class="alert-note row" style="align-items:flex-start;gap:.75rem">${OA.icon("TriangleAlert", 18)}<div><p class="bold">Common mistake to avoid</p><p>${OA.esc(st.commonMistake)}</p></div></div>` : ""}
          ${(st.relatedTopics || []).length ? `<div class="row wrap gap-2"><span class="semibold">Related topics:</span>${st.relatedTopics.map((t) => `<span class="tag">${OA.esc(t)}</span>`).join("")}</div>` : ""}`;
      }
      return `<div class="stack mt-4 small" style="gap:.75rem" aria-live="polite">${inner}</div>`;
    }

    function reviewHtml() {
      const list = r.questions.map((q, i) => ({ q, i })).filter(({ q }) => {
        const ok = isRight(q);
        return ui.filter === "all" || (ui.filter === "correct" && ok) || (ui.filter === "incorrect" && !ok) || (ui.filter === "flagged" && r.flagged[q.id]);
      });
      if (!list.length) return `<p class="glass center muted" style="padding:1.5rem">Nothing here. Try another filter.</p>`;
      return list.map(({ q, i }) => {
        const mine = r.answers[q.id], ok = mine === q.answer;
        const opts = OA.LETTERS.map((l) => {
          const isAns = l === q.answer, isMine = l === mine;
          const cls = isAns ? "is-right" : isMine ? "is-wrong" : "";
          return `<li class="review-option ${cls}"><span class="review-letter">${l}</span><span class="grow">${OA.rich(q.options[l])}</span>
            ${isAns ? `<span class="row gap-1 xs bold" style="color:#059669">${OA.icon("Check", 14)} Correct answer</span>` : ""}
            ${isMine && !isAns ? `<span class="row gap-1 xs bold" style="color:#dc2626">${OA.icon("X", 14)} Your answer</span>` : ""}</li>`;
        }).join("");
        return `<article class="glass review-card">
          <div class="row wrap gap-2 xs semibold">
            <span class="tag tag-fill">Q${i + 1}</span>
            <span class="tag" style="background:${ok ? "#059669" : "#DC2626"};color:#fff;border-color:transparent">${ok ? "Correct" : mine ? "Incorrect" : "Not answered"}</span>
            ${r.flagged[q.id] ? `<span class="tag" style="background:#FCD34D;color:#0f172a;border-color:transparent">${OA.icon("Flag", 12)} Flagged</span>` : ""}
            <span class="faint">${OA.esc(OA.subjectLabel(q.subject))}</span>
            ${q.topic ? `<span class="tag">${OA.esc(q.topic)}</span>` : ""}
            ${q.source === "ai" ? `<span class="ai-tag" title="Written to match the exam syllabus. It is not an official past question.">AI practice question</span>` : ""}
          </div>
          ${q.passage ? `<details class="passage" open><summary>Read the passage</summary><div class="passage-text">${OA.rich(q.passage)}</div></details>` : ""}
          <p class="display semibold mt-3" style="font-size:1.125rem;line-height:1.6">${OA.rich(q.question)}</p>
          <ul class="stack mt-4" style="gap:.5rem">${opts}</ul>
          <div class="explain-actions mt-4" role="group" aria-label="Explain this question">
            ${EXPLAIN_MODES.map(([m, label, icon]) => {
              const on = ui.open[q.id] === m, busy = ui.explain[q.id + "|" + m] === "loading";
              return `<button type="button" class="btn btn-ghost btn-sm explain-btn${on ? " on" : ""}" data-explain="${OA.esc(q.id)}" data-mode="${m}" aria-pressed="${on}">${busy ? OA.icon("Loader2", 15, "spin") : OA.icon(icon, 15)} ${label}</button>`;
            }).join("")}
          </div>
          ${explainHtml(q.id)}</article>`;
      }).join("");
    }

    function paint() { filtersBox.innerHTML = filtersHtml(); reviewBox.innerHTML = reviewHtml(); }
    paint();

    /* ---------- retry mistakes: uses the questions already on this device (works offline, costs nothing) ---------- */
    async function retryMistakes() {
      const wrong = r.questions.filter((q) => !isRight(q));
      if (!wrong.length) return;
      const subjects = Array.from(new Set(wrong.map((q) => q.subject)));
      const questions = subjects.flatMap((sub) => wrong.filter((q) => q.subject === sub));
      const dur = questions.length * 60;
      await OA.db.set("session", {
        id: OA.newId(), mode: "topic", examType: r.examType, subjects, questions, answers: {}, flagged: {}, current: 0,
        startedAt: Date.now(), endsAt: Date.now() + dur * 1000, remaining: dur, durationSec: dur, source: "aloc",
      });
      window.location.href = "/exam";        // a full page load also works offline through the service worker
    }

    /* ---------- explanation (AI tutor; "Explain Answer" falls back to the question bank's own explanation) ---------- */
    async function bankExplanation(qid) {
      const saved = await OA.db.get("explain:" + qid);
      if (saved) return saved;
      const res = await OA.api("/api/questions/" + encodeURIComponent(qid) + "/explain");
      if (res.status === 402) return "locked";
      if (!res.ok) return null;
      await OA.db.set("explain:" + qid, res.data);
      return res.data;
    }

    async function explain(qid, mode) {
      const key = qid + "|" + mode;
      const known = ui.explain[key];
      if (known && typeof known === "object") { ui.open[qid] = ui.open[qid] === mode ? null : mode; paint(); return; }   // tap again to hide
      if (known === "loading") return;
      ui.open[qid] = mode; ui.explain[key] = "loading"; paint();
      const q = r.questions.find((x) => x.id === qid);
      const cached = (await OA.db.get("ai:" + mode + ":" + qid)) || (mode === "standard" ? await OA.db.get("explain:" + qid) : null);
      if (cached) { ui.explain[key] = cached; paint(); return; }          // loaded once already: free, and works offline
      if (!navigator.onLine) { ui.explain[key] = "offline"; paint(); return; }
      try {
        const res = await OA.api("/api/ai-explain", { body: { question: q.question, options: q.options, correct_option: q.answer, student_option: r.answers[qid] || "", mode } });
        if (res.status === 402) ui.explain[key] = "locked";
        else if (res.ok) {
          const result = { explanation: res.data.explanation, ai: true };
          await OA.db.set("ai:" + mode + ":" + qid, result);
          ui.explain[key] = result;
        } else if (mode === "standard") {
          const bank = await bankExplanation(qid);                         // AI is off or busy: use the bank's explanation
          ui.explain[key] = bank || (res.status === 503 ? "unavailable" : "error");
        } else ui.explain[key] = res.status === 503 ? "unavailable" : "error";
      } catch (err) { ui.explain[key] = "error"; }
      paint();
    }

    /* ---------- send the score to a parent on WhatsApp ---------- */
    async function shareParent() {
      const typed = OA.$("#share-name", root);
      let name = OA.setName(typed ? typed.value : "") || OA.getName();
      if (!name) { const me = await OA.db.get("me"); name = me && me.email ? me.email.split("@")[0] : "my child"; }
      const weakest = topics.find((t) => t.topic !== "General");
      const weakLine = weakest ? (weakest.pct >= 100 ? "None. Every topic was answered correctly." : `${weakest.topic} (${weakest.subject}), ${weakest.correct} of ${weakest.total} correct`) : "Not enough topic data yet.";
      const examName = r.mode === "national" ? "Saturday National Mock" : jamb ? "JAMB UTME mock" : r.mode === "topic" ? `Topic drill (${OA.examName(r.examType)})` : r.examType === "neco" ? "NECO practice" : "WAEC practice";
      const text = [`Hello! This is ${name}'s result from TOKLAK CBT.`, "",
        `Exam: ${examName}`, `Score: ${r.total}/${r.max} (${Math.round(r.percent)}%)`, `Time used: ${OA.formatTime(r.durationUsed)}`,
        `Weakest topic to study: ${weakLine}`, "", `Practise the real exam format at ${window.location.origin}`].join("\n");
      window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    }

    OA.on(root, "click", "[data-filter]", (e, el) => { ui.filter = el.dataset.filter; paint(); });
    OA.on(root, "click", "[data-explain]", (e, el) => explain(el.dataset.explain, el.dataset.mode || "standard"));
    OA.on(root, "click", "[data-share-parent]", () => shareParent());
    root.addEventListener("change", (e) => { if (e.target.id === "share-name") OA.setName(e.target.value); });
    OA.on(root, "click", "[data-retry]", () => retryMistakes());

    // Sync note: when the results reach the server (common.js announces "oa-synced"), change the note to "Synced".
    async function refreshSyncNote() {
      const fresh = ((await OA.db.get("results")) || []).find((x) => x.id === r.id);
      const note = OA.$("#sync-note", root);
      if (fresh && fresh.synced && note) note.innerHTML = OA.icon("Cloud", 16) + " Synced";
    }
    window.addEventListener("oa-synced", refreshSyncNote);

    // Confetti for a good score (skipped quietly if the script isn't available).
    if (r.percent >= 70 && window.confetti) {
      const fire = (o) => window.confetti(Object.assign({ particleCount: 90, spread: 70, colors: ["#059669", "#2563EB", "#FBBF24", "#ffffff"] }, o));
      fire({ origin: { x: 0.2, y: 0.7 }, angle: 60 });
      fire({ origin: { x: 0.8, y: 0.7 }, angle: 120 });
    }
  };

  // On the /results page, draw straight away.
  const page = document.querySelector("[data-results-page]");
  if (page) OA.renderResults(page, new URLSearchParams(window.location.search).get("id"));
})();
