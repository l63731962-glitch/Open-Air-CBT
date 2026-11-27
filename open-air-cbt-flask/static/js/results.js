/* =====================================================================
   Results screen: score, topic accuracy, and a review of every question.
   OA.renderResults(element, id) draws it. It is used by:
     * /results?id=...   (this file starts it automatically, see the bottom)
     * /exam             (exam.js calls it right after submitting)
   The finished test is read from this device (IndexedDB), so it works offline.
   ===================================================================== */
(function () {
  "use strict";

  OA.renderResults = async function (root, id) {
    const all = (await OA.db.get("results")) || [];
    const r = all.find((x) => x.id === id) || all[0] || null;
    window.scrollTo(0, 0);

    if (!r) {
      root.innerHTML = `<main class="results-empty"><div><p class="display bold" style="font-size:1.5rem">No results yet</p>
        <a href="/" class="btn btn-accent mt-4">Start an exam</a></div></main>`;
      return;
    }

    const accent = r.examType === "utme" ? OA.JAMB : OA.WAEC;
    const jamb = r.mode === "jamb";
    const ui = { filter: "all", explain: {}, open: {} };     // explain[qid]: "loading" | "offline" | "locked" | "error" | object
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
        <a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>
        <div class="row gap-2">
          <span class="row gap-1 xs muted" id="sync-note">${r.synced ? OA.icon("Cloud", 16) + " Synced" : OA.icon("CloudOff", 16) + " Saved on device, will sync when online"}</span>
          ${OA.themeButton()}
        </div>
      </header>

      <section class="glass score-card fade-up">
        ${OA.ring({ value: r.percent, size: 190, stroke: 16, color: accent, inner: `<div><p class="display extrabold score-num">${r.total}</p><p class="small semibold faint">${jamb ? "out of " + r.max : "percent"}</p></div>` })}
        <div class="score-text">
          <p class="display extrabold" style="font-size:1.875rem">${headline}</p>
          <p class="muted mt-2">${counts.correct} of ${counts.all} correct in ${OA.formatTime(r.durationUsed)}.${!jamb && r.examType === "waec" ? ` Estimated WAEC grade: <b>${OA.waecGrade(r.percent)}</b>.` : ""}</p>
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
      const st = ui.explain[qid];
      if (!ui.open[qid] || !st) return "";
      let inner = "";
      if (st === "loading") inner = `<p class="faint">Loading explanation…</p>`;
      else if (st === "offline") inner = `<p class="alert alert-warn">You're offline. Reconnect and tap again to load this explanation.</p>`;
      else if (st === "error") inner = `<p class="alert alert-error">Couldn't load the explanation. Tap Explain answer to retry.</p>`;
      else if (st === "locked") inner = `<div class="alert-note row" style="align-items:flex-start;gap:.75rem">${OA.icon("Lock", 18)}
          <div><p class="bold">Explanations come with activation</p>
          <p>${OA.esc(OA.cfg.priceLine)}. Activate once and every answer gets a full explanation and the common mistake to avoid. <a href="/billing" class="bold" style="text-decoration:underline">Activate now</a></p></div></div>`;
      else {
        inner = `<div class="explain-box">${OA.rich(st.explanation)}</div>
          ${st.commonMistake ? `<div class="alert-note row" style="align-items:flex-start;gap:.75rem">${OA.icon("TriangleAlert", 18)}<div><p class="bold">Common mistake to avoid</p><p>${OA.esc(st.commonMistake)}</p></div></div>` : ""}
          ${(st.relatedTopics || []).length ? `<div class="row wrap gap-2"><span class="semibold">Related topics:</span>${st.relatedTopics.map((t) => `<span class="tag">${OA.esc(t)}</span>`).join("")}</div>` : ""}`;
      }
      return `<div class="stack mt-4 small" style="gap:.75rem">${inner}</div>`;
    }

    function reviewHtml() {
      const list = r.questions.map((q, i) => ({ q, i })).filter(({ q }) => {
        const ok = isRight(q);
        return ui.filter === "all" || (ui.filter === "correct" && ok) || (ui.filter === "incorrect" && !ok) || (ui.filter === "flagged" && r.flagged[q.id]);
      });
      if (!list.length) return `<p class="glass center muted" style="padding:1.5rem">Nothing here. Try another filter.</p>`;
      return list.map(({ q, i }) => {
        const mine = r.answers[q.id], ok = mine === q.answer, st = ui.explain[q.id];
        const opts = OA.LETTERS.map((l) => {
          const isAns = l === q.answer, isMine = l === mine;
          const cls = isAns ? "is-right" : isMine ? "is-wrong" : "";
          return `<li class="review-option ${cls}"><span class="review-letter">${l}</span><span class="grow">${OA.rich(q.options[l])}</span>
            ${isAns ? `<span class="row gap-1 xs bold" style="color:#059669">${OA.icon("Check", 14)} Correct answer</span>` : ""}
            ${isMine && !isAns ? `<span class="row gap-1 xs bold" style="color:#dc2626">${OA.icon("X", 14)} Your answer</span>` : ""}</li>`;
        }).join("");
        const shown = ui.open[q.id] && typeof st === "object";
        return `<article class="glass review-card">
          <div class="row wrap gap-2 xs semibold">
            <span class="tag tag-fill">Q${i + 1}</span>
            <span class="tag" style="background:${ok ? "#059669" : "#DC2626"};color:#fff;border-color:transparent">${ok ? "Correct" : mine ? "Incorrect" : "Not answered"}</span>
            ${r.flagged[q.id] ? `<span class="tag" style="background:#FCD34D;color:#0f172a;border-color:transparent">${OA.icon("Flag", 12)} Flagged</span>` : ""}
            <span class="faint">${OA.esc(OA.subjectLabel(q.subject))}</span>
            ${q.topic ? `<span class="tag">${OA.esc(q.topic)}</span>` : ""}
          </div>
          <p class="display semibold mt-3" style="font-size:1.125rem;line-height:1.6">${OA.rich(q.question)}</p>
          <ul class="stack mt-4" style="gap:.5rem">${opts}</ul>
          <button type="button" class="btn btn-ghost mt-4" data-explain="${OA.esc(q.id)}" aria-expanded="${!!ui.open[q.id]}">
            ${st === "loading" ? OA.icon("Loader2", 16, "spin") : OA.icon("Lightbulb", 16)} ${shown ? "Hide explanation" : "Explain answer"}</button>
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

    /* ---------- explanation ---------- */
    async function explain(qid) {
      const st = ui.explain[qid];
      if (st && typeof st === "object") { ui.open[qid] = !ui.open[qid]; paint(); return; }
      if (st === "loading") return;
      ui.open[qid] = true; ui.explain[qid] = "loading"; paint();
      const cached = await OA.db.get("explain:" + qid);        // already loaded once: free, and works offline
      if (cached) { ui.explain[qid] = cached; paint(); return; }
      if (!navigator.onLine) { ui.explain[qid] = "offline"; paint(); return; }
      try {
        const res = await OA.api("/api/questions/" + encodeURIComponent(qid) + "/explain");
        if (res.status === 402) { ui.explain[qid] = "locked"; paint(); return; }
        if (!res.ok) throw new Error("failed");
        await OA.db.set("explain:" + qid, res.data);
        ui.explain[qid] = res.data;
      } catch (err) { ui.explain[qid] = "error"; }
      paint();
    }

    OA.on(root, "click", "[data-filter]", (e, el) => { ui.filter = el.dataset.filter; paint(); });
    OA.on(root, "click", "[data-explain]", (e, el) => explain(el.dataset.explain));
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
