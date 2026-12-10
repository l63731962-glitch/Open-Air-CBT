/* =====================================================================
   My results (/my-results): every past test, newest first.
   * Tests taken on THIS phone are kept on the phone (the last 60) with every question, so they open the full review.
   * Tests from other phones come from the server (score, subjects and topics). Tapping one shows that summary;
     the full question review stays on the phone where the test was taken.
   * Filters: exam (JAMB, WAEC, NECO, Saturday National Mock) and subject.
   ===================================================================== */
(function () {
  "use strict";
  const app = document.getElementById("app");
  const S = { local: [], remote: [], exam: "all", subject: "", loadingRemote: true, offline: !navigator.onLine };

  const EXAMS = [["all", "All"], ["utme", "JAMB"], ["waec", "WAEC"], ["neco", "NECO"], ["national", "National Mock"]];

  function title(r) {
    if (r.mode === "national") return "Saturday National Mock";
    if (r.mode === "jamb") return "JAMB UTME mock";
    if (r.mode === "topic") return `Topic drill (${OA.examName(r.examType)})`;
    if (r.mode === "neco" || r.examType === "neco") return "NECO practice";
    if (r.mode === "battle") return "Speed Battle";
    return "WAEC practice";
  }
  const badge = (r) => (r.mode === "national" ? ["National", "#7c3aed"] : [OA.examName(r.examType).replace(" UTME", ""), OA.examColor(r.examType)]);
  const isJamb = (r) => r.mode === "jamb" || r.mode === "national";
  // Questions right out of questions asked (WAEC/NECO results keep their score as a percent, so count from the subjects).
  const counts = (r) => (r.subjects || []).reduce((a, x) => [a[0] + (x.correct || 0), a[1] + (x.total || 0)], [0, 0]);

  function merged() {
    const seen = new Set(S.local.map((r) => r.id));
    const local = S.local.map((r) => Object.assign({ here: true }, r));
    const remote = S.remote.filter((r) => !seen.has(r.id)).map((r) => Object.assign({ here: false }, r));
    return local.concat(remote).sort((a, b) => b.finishedAt - a.finishedAt);
  }
  function filtered(list) {
    return list.filter((r) => {
      if (S.exam === "national" && r.mode !== "national") return false;
      if (S.exam !== "all" && S.exam !== "national" && (r.examType !== S.exam || r.mode === "national")) return false;
      if (S.subject && !(r.subjects || []).some((x) => x.subject === S.subject)) return false;
      return true;
    });
  }

  function itemHtml(r) {
    const [b, color] = badge(r);
    const when = new Date(r.finishedAt);
    const subs = (r.subjects || []).map((x) => `${OA.subjectLabel(x.subject)} ${x.correct}/${x.total}`).join(" · ");
    const score = isJamb(r) ? `<b>${r.total}/400</b><span>${Math.round(r.percent)}%</span>`
      : `<b>${Math.round(r.percent)}%</b><span>${counts(r)[0]}/${counts(r)[1]} correct${r.examType === "waec" || r.examType === "neco" ? " · " + OA.waecGrade(r.percent) : ""}</span>`;
    return `<li><a class="glass hist-item" href="/results?id=${encodeURIComponent(r.id)}&from=history">
      <span class="hist-badge" style="background:${color}">${OA.esc(b)}</span>
      <span><span class="hist-title">${OA.esc(title(r))}</span>${r.here ? "" : `<span class="where" title="Taken on another phone or browser">Other device</span>`}
        <span class="hist-meta" style="display:block">${when.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, ${when.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })} · ${OA.formatTime(r.durationUsed || 0)}</span>
        ${subs ? `<span class="hist-subj" style="display:block">${OA.esc(subs)}</span>` : ""}</span>
      <span class="hist-score">${score}</span></a></li>`;
  }

  function render() {
    const all = merged();
    const list = filtered(all);
    const subjects = [...new Set(all.flatMap((r) => (r.subjects || []).map((x) => x.subject)))].sort((a, b) => OA.subjectLabel(a).localeCompare(OA.subjectLabel(b)));
    const jambs = list.filter(isJamb);
    const best = jambs.length ? Math.max(...jambs.map((r) => r.total)) : null;
    const avg = list.length ? Math.round(list.reduce((a, r) => a + r.percent, 0) / list.length) : null;
    let months = "", current = "";
    for (const r of list) {
      const m = new Date(r.finishedAt).toLocaleDateString("en-NG", { month: "long", year: "numeric" });
      if (m !== current) { months += `${current ? "</ul>" : ""}<p class="hist-month">${OA.esc(m)}</p><ul class="hist-list">`; current = m; }
      months += itemHtml(r);
    }
    if (current) months += "</ul>";
    const note = S.offline ? `<p class="small muted mt-2">${OA.icon("WifiOff", 14)} Offline: showing the tests saved on this phone. Tests from other devices appear when you are online.</p>`
      : S.loadingRemote ? `<p class="small muted mt-2">Checking for tests from your other devices…</p>` : "";
    app.innerHTML = `<div class="hist">
      <header class="hist-top"><a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>${OA.themeButton()}</header>
      <h1 class="h1 mt-6" style="font-size:2rem">My results</h1>
      <p class="muted mt-1">Every test you have finished, newest first. Tap one to see it again.</p>
      ${note}
      <div class="hist-filters">
        ${EXAMS.map(([id, label]) => `<button type="button" class="chip${S.exam === id ? " on" : ""}" data-exam="${id}" aria-pressed="${S.exam === id}">${label}</button>`).join("")}
        <select class="select" id="subject-filter" aria-label="Subject"><option value="">All subjects</option>
          ${subjects.map((s) => `<option value="${s}" ${S.subject === s ? "selected" : ""}>${OA.esc(OA.subjectLabel(s))}</option>`).join("")}</select>
      </div>
      ${list.length ? `<div class="hist-sum">
        <div class="glass"><span class="small muted">Tests</span><b>${list.length}</b></div>
        <div class="glass"><span class="small muted">Average</span><b>${avg}%</b></div>
        ${best !== null ? `<div class="glass"><span class="small muted">Best JAMB score</span><b>${best}/400</b></div>` : ""}
      </div>${months}`
      : `<div class="glass hist-empty mt-6"><p class="h3">${all.length ? "No tests match these filters." : "No finished tests yet."}</p>
          <a href="/" class="btn btn-accent mt-4">Start a test</a></div>`}
      <p class="xs faint mt-6">Tests marked "Other device" show your score, subjects and topics. The full question-by-question review is kept on the phone where you took that test.</p>
    </div>`;
  }

  OA.on(app, "click", "[data-exam]", (e, el) => { S.exam = el.dataset.exam; render(); });
  app.addEventListener("change", (e) => { if (e.target.id === "subject-filter") { S.subject = e.target.value; render(); } });

  (async () => {
    S.local = ((await OA.db.get("results").catch(() => [])) || []).filter((r) => r && r.id);
    render();
    if (S.offline) return;
    OA.syncPending();                                          // make sure tests finished offline reach the server too
    try {
      const res = await OA.api("/api/results?limit=200");
      if (res.status === 401) { window.location.href = "/login?next=/my-results"; return; }
      if (res.ok) S.remote = res.data.results || [];
    } catch { S.offline = true; }
    S.loadingRemote = false;
    render();
  })();
})();
