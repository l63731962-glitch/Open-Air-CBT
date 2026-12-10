/* =====================================================================
   The exam screen.
   * The exam lives in IndexedDB ("session"), so it keeps working with no network.
   * Every answer is saved on the device straight away.
   * When the student submits (or time runs out) we mark it on the device,
     save the result, and show it on this same page (results.js).
   ===================================================================== */
(function () {
  "use strict";

  const root = document.getElementById("app");
  let s = null;            // the exam: { questions, answers, flagged, current, endsAt, ... }
  let left = 0;            // seconds left
  let finished = false;
  let calcOn = false;
  let confirming = false;
  let online = navigator.onLine;
  let timerId = null;
  let shownId = null;

  const accent = () => OA.examColor(s.examType);
  const here = () => s.questions[s.current];
  const save = () => { if (!finished) OA.db.set("session", Object.assign({}, s, { remaining: left })); };

  function imageUrl(u) { return typeof u === "string" && /^(https?:)?\/\//i.test(u) ? u : ""; }   // only http(s) pictures

  /* ------------------------------ drawing ------------------------------ */
  function timerClass() { return left <= 120 ? "t-danger pulse" : left <= 600 ? "t-warn" : "t-ok"; }

  function statusClass(i) {
    const x = s.questions[i];
    const cls = ["nav-btn"];
    if (s.flagged[x.id]) cls.push("is-flagged"); else if (s.answers[x.id]) cls.push("is-answered");
    if (i === s.current) cls.push("is-current");
    return cls.join(" ");
  }

  function render() {
    const q = here();
    const inSubject = s.questions.map((x, i) => (x.subject === q.subject ? i : -1)).filter((i) => i >= 0);
    const answered = Object.keys(s.answers).length;
    const flaggedN = Object.keys(s.flagged).length;
    const isFlagged = !!s.flagged[q.id];
    const img = imageUrl(q.image);
    root.style.setProperty("--accent", accent());
    const animate = shownId !== q.id;          // slide the card in only when the question changes, not on every answer click
    shownId = q.id;

    const tabs = s.subjects.length > 1 ? s.subjects.map((sub) =>
      `<button type="button" class="subject-tab${sub === q.subject ? " on" : ""}" data-subject="${OA.esc(sub)}">${OA.esc(OA.subjectLabel(sub))}</button>`).join("") : "";

    const options = OA.LETTERS.map((l) => {
      const on = s.answers[q.id] === l;
      return `<button type="button" role="radio" aria-checked="${on}" class="option${on ? " on" : ""}" data-pick="${l}">
        <span class="option-letter">${l}</span><span class="option-text">${OA.rich(q.options[l])}</span></button>`;
    }).join("");

    const navBtns = inSubject.map((i, n) => {
      const x = s.questions[i];
      const label = `Question ${n + 1}${s.answers[x.id] ? ", answered" : ""}${s.flagged[x.id] ? ", flagged" : ""}`;
      return `<button type="button" class="${statusClass(i)}" data-go="${i}" aria-label="${label}" ${i === s.current ? 'aria-current="true"' : ""}>${n + 1}</button>`;
    }).join("");

    root.innerHTML = `
    <div class="exam-shell">
      <header class="exam-top glass">
        <div class="exam-top-in">
          <span class="exam-badge">${s.national ? "National Mock" : OA.examName(s.examType)}</span>
          <nav class="subject-tabs" aria-label="Subjects">${tabs}</nav>
          <div class="exam-tools">
            ${online ? "" : `<span class="offline-pill hide-sm">${OA.icon("WifiOff", 14)} Offline: progress saved on this device</span>`}
            <div id="timer" role="timer" aria-label="Time left" class="timer ${timerClass()}">${OA.formatTime(left)}</div>
            <button type="button" class="btn btn-ghost btn-icon${calcOn ? " is-on" : ""}" data-action="calc" aria-label="Calculator" aria-pressed="${calcOn}">${OA.icon("Calculator", 18)}</button>
            ${OA.themeButton()}
            <button type="button" class="btn btn-accent" data-action="submit">${OA.icon("Send", 16)} Submit</button>
          </div>
        </div>
      </header>

      <main class="exam-main">
        <section aria-live="polite">
          <div class="glass question-card${animate ? " fade-up" : ""}">
            <div class="row between wrap gap-3">
              <p class="small semibold muted">Question ${inSubject.indexOf(s.current) + 1} of ${inSubject.length}
                <span class="faint" style="margin:0 .5rem">|</span>${OA.esc(OA.subjectLabel(q.subject))}${q.year ? `, <span class="past-tag">${q.exam ? OA.esc(q.exam === "jamb" ? "JAMB" : q.exam.toUpperCase()) + " " : ""}${OA.esc(q.year)}</span>` : ""}${q.source === "ai" ? ` <span class="ai-tag" title="Written to match the exam syllabus. It is not an official past question.">AI practice question</span>` : ""}</p>
              <button type="button" class="btn btn-sm ${isFlagged ? "btn-flagged" : "btn-ghost"}" data-action="flag" aria-pressed="${isFlagged}">${OA.icon("Flag", 15)} ${isFlagged ? "Flagged" : "Flag for review"}</button>
            </div>
            ${q.passage ? `<details class="passage" open><summary>Read the passage</summary><div class="passage-text">${OA.rich(q.passage)}</div></details>` : ""}
            <h1 class="question-text">${OA.rich(q.question)}</h1>
            ${img ? `<img class="question-img" src="${OA.esc(img)}" alt="Diagram for this question">` : ""}
            <div class="options" role="radiogroup" aria-label="Answer options">${options}</div>
            <div class="row between mt-6">
              <button type="button" class="btn btn-ghost" data-step="-1" ${s.current === 0 ? "disabled" : ""}>${OA.icon("ChevronLeft", 18)} Previous</button>
              <button type="button" class="btn btn-accent" data-step="1" ${s.current === s.questions.length - 1 ? "disabled" : ""}>Next ${OA.icon("ChevronRight", 18)}</button>
            </div>
          </div>
        </section>

        <aside class="glass navigator" aria-label="Question navigator">
          <p class="display bold">${OA.esc(OA.subjectLabel(q.subject))}</p>
          <p class="small muted">${answered} of ${s.questions.length} answered${flaggedN ? ", " + flaggedN + " flagged" : ""}</p>
          <div class="nav-grid">${navBtns}</div>
          <ul class="legend xs muted">
            <li><i class="dot dot-answered"></i> Answered</li>
            <li><i class="dot dot-empty"></i> Unanswered</li>
            <li><i class="dot dot-flagged"></i> Flagged for review</li>
            <li><i class="dot dot-ring"></i> Current</li>
          </ul>
        </aside>
      </main>

      <footer class="key-legend glass" aria-label="Keyboard shortcuts">
        <span class="key-legend-title">${OA.icon("Keyboard", 16)} Keyboard</span>
        <span class="key-item"><kbd>A</kbd><kbd>B</kbd><kbd>C</kbd><kbd>D</kbd> Answer</span>
        <span class="key-item"><kbd>N</kbd> Next</span>
        <span class="key-item"><kbd>P</kbd> Previous</span>
        <span class="key-item"><kbd>F</kbd> Flag</span>
        <span class="key-item"><kbd>S</kbd> Submit</span>
        <span class="key-item"><kbd>R</kbd> Reverse (close submit box)</span>
      </footer>
    </div>`;
  }

  /* ------------------------------ actions ------------------------------ */
  function change() { save(); render(); }
  function go(i) { s.current = Math.min(Math.max(i, 0), s.questions.length - 1); change(); window.scrollTo(0, 0); }
  function pick(letter) { s.answers[here().id] = letter; change(); }
  function flag() {
    const id = here().id;
    if (s.flagged[id]) delete s.flagged[id]; else s.flagged[id] = true;
    change();
  }

  async function askSubmit() {
    if (confirming || finished) return;
    confirming = true;
    const answered = Object.keys(s.answers).length, total = s.questions.length;
    const flaggedN = Object.keys(s.flagged).length;
    const html = `<p>You answered <b>${answered}</b> of <b>${total}</b> questions.</p>
      ${total - answered > 0 ? `<p class="mt-1" style="color:#dc2626">${total - answered} unanswered will be marked wrong.</p>` : ""}
      ${flaggedN > 0 ? `<p class="mt-1">${flaggedN} flagged for review.</p>` : ""}
      <p class="mt-1">${OA.formatTime(left)} left. You can't change answers after submitting.</p>`;
    const yes = await OA.confirmModal({ title: "Submit your exam?", html, confirmLabel: "Submit now", accent: accent() });
    confirming = false;
    if (yes) submit();
  }

  /* The Saturday National Mock: the answers are only on the server. Send the student's choices, get the marked paper back. */
  async function markNational() {
    root.innerHTML = `<div class="page-center"><div class="glass center" style="max-width:28rem;padding:2rem">
      <p class="h3">${OA.icon("Loader2", 20, "spin")} Marking your National Mock…</p>
      <p class="small muted mt-2" id="nat-msg">Your answers are saved on this phone.</p>
      <button type="button" class="btn btn-accent mt-4 hidden" id="nat-retry">Try again</button></div></div>`;
    for (;;) {
      let res = null;
      try { res = await OA.api("/api/national/submit", { body: { answers: s.answers } }); } catch { res = null; }
      if (res && res.ok) {
        const key = res.data.answers || {};
        s.questions.forEach((q) => { if (key[q.id]) q.answer = key[q.id]; });
        s.official = { score: res.data.score, breakdown: res.data.breakdown };
        await OA.db.set("session", Object.assign({}, s, { remaining: left }));
        return true;
      }
      const msg = document.getElementById("nat-msg"), btn = document.getElementById("nat-retry");
      if (msg) msg.textContent = res && res.data && res.data.error ? res.data.error
        : "No connection. Your answers are saved on this phone. Connect to the internet and tap Try again.";
      if (res && (res.status === 404 || res.status === 401)) return false;
      if (btn) btn.classList.remove("hidden");
      await new Promise((resolve) => {                     // wait for a tap on Try again, or for the network to come back
        const go = () => { window.removeEventListener("online", go); resolve(); };
        if (btn) btn.onclick = go;
        window.addEventListener("online", go);
      });
    }
  }

  async function submit() {
    if (finished) return;
    finished = true;
    clearInterval(timerId);
    OA.closeCalculator();
    if (s.national && !s.official && !(await markNational())) return;
    const result = OA.gradeSession(Object.assign({}, s, { remaining: left }));      // marked on the device
    if (s.official) { result.total = s.official.score; result.percent = (s.official.score / result.max) * 100; }   // the server's official mark
    const all = (await OA.db.get("results")) || [];
    await OA.db.set("results", [result].concat(all).slice(0, 60));        // the last 60 tests stay on the phone with every question
    await OA.db.del("session");
    // Show the results on this page. Going to a new page might need the network, and the student may be offline.
    history.replaceState(null, "", "/results?id=" + encodeURIComponent(result.id));
    document.body.dataset.presence = "browsing";
    root.innerHTML = '<div id="results-root"></div>';
    OA.renderResults(document.getElementById("results-root"), result.id);
    OA.syncPending();
  }

  function tick() {
    if (finished) return;
    left = Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000));
    const t = document.getElementById("timer");
    if (t) { t.textContent = OA.formatTime(left); t.className = "timer " + timerClass(); }
    tickCount++;
    if (tickCount % 5 === 0) save();           // safety save every 5 seconds
    if (left <= 0) { submit(); }
  }
  let tickCount = 0;

  /* ------------------------------ clicks and keyboard ------------------------------ */
  OA.on(root, "click", "[data-pick]", (e, el) => { if (!finished) pick(el.dataset.pick); });
  OA.on(root, "click", "[data-go]", (e, el) => { if (!finished) go(Number(el.dataset.go)); });
  OA.on(root, "click", "[data-step]", (e, el) => { if (!finished) go(s.current + Number(el.dataset.step)); });
  OA.on(root, "click", "[data-subject]", (e, el) => { if (!finished) go(s.questions.findIndex((x) => x.subject === el.dataset.subject)); });
  OA.on(root, "click", "[data-action]", (e, el) => {
    if (finished) return;
    const a = el.dataset.action;
    if (a === "flag") flag();
    else if (a === "submit") askSubmit();
    else if (a === "calc") OA.toggleCalculator({ accent: accent(), onChange: (open) => { calcOn = open; const b = root.querySelector('[data-action="calc"]'); if (b) { b.classList.toggle("is-on", open); b.setAttribute("aria-pressed", String(open)); } } });
  });

  window.addEventListener("keydown", (e) => {
    if (!s || finished || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const k = e.key.toLowerCase();
    if (confirming) {                                         // the Submit box is open: R reverses (closes it and keeps working)
      if (k === "r") { const no = document.querySelector(".modal-backdrop [data-no]"); if (no) { no.click(); e.preventDefault(); } }
      return;
    }
    if (k.length === 1 && "abcd".includes(k)) pick(k.toUpperCase());
    else if (k === "n" || k === "arrowright") go(s.current + 1);
    else if (k === "p" || k === "arrowleft") go(s.current - 1);
    else if (k === "f") flag();
    else if (k === "s") askSubmit();
    else return;
    e.preventDefault();
  });

  OA.onOnline((now) => { if (now === online) return; online = now; if (s && !finished) render(); });

  /* ------------------------------ start ------------------------------ */
  OA.db.get("session").then((saved) => {
    if (!saved || !saved.questions || !saved.questions.length) { window.location.replace("/"); return; }
    s = saved;
    left = Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000));
    render();
    tick();
    timerId = setInterval(tick, 1000);
  });
})();
