/* =====================================================================
   WAEC Theory and Essay Grader (/theory-grader)
   The student picks a subject, writes or generates a theory question, then either types the answer
   or photographs the notebook. The server marks it with the AI (strict WAEC marking-scheme rules) and
   we show: the score, the marking-scheme breakdown, and a model answer with corrections.
   ===================================================================== */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const MARKS = [5, 10, 15, 20, 25, 30, 40, 50];
  const MAX_SIDE = 1600;                 // photos are shrunk to this many pixels on the longest side before uploading
  const MAX_DATA_URL = 1_300_000;        // about 1 MB after shrinking (the server accepts up to ~2.4 MB)

  // A few WAEC-style questions to start from. "Generate sample question" picks one of these.
  const BANK = {
    english: [
      [20, "Write a letter to your Principal (about 250 words) asking for permission to organise an inter-house debate in your school. Give the purpose, the date you suggest and how the debate will benefit students."],
      [20, "Write an article for your school magazine on the causes and dangers of examination malpractice, and suggest ways it can be stopped."]],
    mathematics: [
      [10, "A trader bought a bag of rice for N45,000 and sold it for N54,000. (a) Calculate his percentage profit. (b) At what price should he have sold it to make a 30% profit? Show all your working."],
      [10, "Solve the simultaneous equations 2x + y = 7 and x - y = 2. Hence find the value of 3x + 2y."]],
    physics: [
      [10, "(a) State Newton's second law of motion. (b) A body of mass 5 kg is acted on by a force of 20 N. Calculate its acceleration and the distance it covers in 4 s from rest."],
      [10, "(a) Define electromotive force. (b) A cell of e.m.f. 6 V and internal resistance 1 ohm is connected to a 5 ohm resistor. Calculate the current in the circuit and the terminal p.d."]],
    chemistry: [
      [10, "(a) State two differences between an acid and a base. (b) Write a balanced equation for the reaction between dilute hydrochloric acid and sodium hydroxide. (c) Name one indicator and its colour in an acid."],
      [10, "Describe how you would prepare and collect a dry sample of hydrogen gas in the laboratory. Include the equation for the reaction and one test for the gas."]],
    biology: [
      [10, "(a) Define photosynthesis. (b) Write the word equation for it. (c) State three factors that affect the rate of photosynthesis."],
      [10, "Describe the path of a piece of starchy food from the mouth until it is absorbed into the blood, naming the enzymes involved."]],
    economics: [
      [10, "(a) What is inflation? (b) Explain four causes of inflation in Nigeria."],
      [10, "(a) Define demand. (b) State and explain four factors that can shift the demand curve for garri."]],
    government: [
      [10, "Explain five features of a federal system of government, using Nigeria as an example."],
      [10, "(a) Define the rule of law. (b) State four ways in which the rule of law can be violated in a democracy."]],
    literature: [
      [20, "With reference to a play you have studied, discuss one major theme and show how the playwright presents it."],
      [10, "Write a critical appreciation of the use of imagery in any poem you have studied."]],
  };

  const state = { subject: "biology", marks: 10, mode: "type", photo: null, text: "", busy: false, quota: null, result: null, error: null };
  let seen = -1;

  /* ------------------------------ photo: shrink before upload ------------------------------ */
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file could not be read as a picture.")); };
      img.src = url;
    });
  }

  async function shrink(file) {
    const img = await loadImage(file);
    let scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    for (let attempt = 0; attempt < 5; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", attempt < 2 ? 0.85 : 0.7);
      if (dataUrl.length <= MAX_DATA_URL) return dataUrl;
      scale *= 0.75;
    }
    throw new Error("That photo is too large. Move closer to the page and try again.");
  }

  /* ------------------------------ drawing ------------------------------ */
  function quotaHtml() {
    const q = state.quota;
    if (!q) return "";
    const text = q.activated ? `${q.left} of ${q.limit} markings left today` : q.left > 0 ? "1 free marking left" : "Free marking used";
    return `<span class="quota-pill${q.left <= 0 ? " is-out" : ""}">${text}</span>`;
  }

  function subjectOptions() {
    return OA.SUBJECTS.map((s) => `<option value="${s.slug}" ${s.slug === state.subject ? "selected" : ""}>${OA.esc(s.label)}</option>`).join("");
  }

  function answerBoxHtml() {
    if (state.mode === "photo") {
      return `<div class="photo-box" id="photo-box">
        ${state.photo ? `<img src="${state.photo}" alt="Your notebook page">` : `<p class="muted small">Take a clear, well-lit photo of your answer. Write on one side and keep the page flat.</p>`}
        <div class="row wrap gap-2" style="justify-content:center">
          <label class="btn btn-accent btn-sm" for="photo-input" style="cursor:pointer">${OA.icon("Camera", 15)} ${state.photo ? "Retake photo" : "Take or choose photo"}</label>
          ${state.photo ? `<button type="button" class="btn btn-ghost btn-sm" data-act="clear-photo">Remove</button>` : ""}
        </div>
        <input class="visually-hidden-input" id="photo-input" type="file" accept="image/*" capture="environment"></div>`;
    }
    return `<textarea class="textarea" id="answer-text" rows="10" maxlength="6000" placeholder="Type your full answer here, as you would write it in the exam hall."></textarea>
      <p class="xs faint mt-1"><span id="answer-count">0</span> / 6000 characters</p>`;
  }

  function resultHtml() {
    const r = state.result;
    if (!r) return "";
    const pct = r.max ? (r.score / r.max) * 100 : 0;
    const color = pct >= 70 ? "#059669" : pct >= 50 ? "#F59E0B" : "#DC2626";
    const list = (items, cls, icon) => items.length ? `<ul class="point-list ${cls} mt-2">${items.map((t) => `<li>${OA.icon(icon, 16)}<span>${OA.rich(t)}</span></li>`).join("")}</ul>` : "";
    return `<section class="glass panel mt-6 fade-up" id="result" aria-label="Your marked answer" tabindex="-1">
      <div class="result-top">
        ${OA.ring({ value: pct, size: 150, stroke: 14, color, inner: `<div><p class="display extrabold" style="font-size:1.75rem">${OA.esc(String(r.score))}/${OA.esc(String(r.max))}</p><p class="xs semibold faint">${Math.round(pct)}%</p></div>` })}
        <div><h2 class="h2">${pct >= 70 ? "Strong answer." : pct >= 50 ? "A fair attempt." : "Needs more work."}</h2>
          <p class="muted mt-2">${OA.esc(r.feedback || "")}</p>
          ${!r.legible ? `<p class="alert alert-warn mt-3">Some of your handwriting was hard to read, so marks may be lower than they should be. Write larger and retake the photo.</p>` : ""}</div>
      </div>

      ${r.transcription && r.fromPhoto ? `<details class="transcript mt-5"><summary>What the grader read from your photo</summary><p class="pre-line small mt-2">${OA.esc(r.transcription)}</p></details>` : ""}

      <h3 class="h3 mt-6">Marking scheme breakdown</h3>
      <div class="stack mt-3" style="gap:.5rem">${(r.breakdown || []).map((b) => `<div class="mark-row"><span class="semibold">${OA.rich(b.point)}</span>
        <span class="mark-score" style="color:${b.marksAwarded >= b.marksAvailable ? "#059669" : b.marksAwarded > 0 ? "#d97706" : "#dc2626"}">${b.marksAwarded}/${b.marksAvailable}</span>${b.comment ? `<p>${OA.rich(b.comment)}</p>` : ""}</div>`).join("") || `<p class="muted small">No breakdown was returned.</p>`}</div>

      <div class="field-row mt-6" style="grid-template-columns:repeat(auto-fit,minmax(15rem,1fr))">
        <div><h3 class="h3" style="font-size:1rem">Points you earned</h3>${list(r.pointsEarned || [], "good", "CircleCheck") || `<p class="muted small mt-2">None this time.</p>`}</div>
        <div><h3 class="h3" style="font-size:1rem">Points you missed</h3>${list(r.pointsMissed || [], "bad", "TriangleAlert") || `<p class="muted small mt-2">Nothing missed.</p>`}</div>
      </div>

      ${(r.corrections || []).length ? `<h3 class="h3 mt-6">Corrections</h3>${list(r.corrections, "bad", "X")}` : ""}
      <h3 class="h3 mt-6">Model answer</h3>
      <div class="model-answer mt-2">${OA.rich(r.modelAnswer || "")}</div>
      <button type="button" class="btn btn-accent mt-6" data-act="again">${OA.icon("RotateCcw", 16)} Mark another answer</button>
    </section>`;
  }

  function errorHtml() {
    const e = state.error;
    if (!e) return "";
    return `<div role="alert" class="alert alert-error mt-4">${OA.esc(e.text)}${e.upgrade ? ` <a href="/billing" class="bold" style="text-decoration:underline">Activate once for ${OA.naira(OA.cfg.price)}</a>` : ""}</div>`;
  }

  function render() {
    const keep = document.getElementById("question");
    const keptQuestion = keep ? keep.value : "";
    app.innerHTML = `
      <header class="page-head"><a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>
        <div class="row gap-2">${quotaHtml()}${OA.themeButton()}</div></header>

      <section class="mt-6"><h1 class="h1">WAEC Theory Grader</h1>
        <p class="muted mt-2" style="max-width:38rem">Write or photograph your answer and get it marked the WAEC way: a score, the marks you earned and missed, and a model answer to learn from.</p></section>

      <section class="glass panel mt-6" aria-label="Your question and answer">
        <div class="field-row two">
          <label class="label">Subject<select class="select" id="subject">${subjectOptions()}</select></label>
          <label class="label">Marks for this question<select class="select" id="marks">${MARKS.map((m) => `<option ${m === state.marks ? "selected" : ""}>${m}</option>`).join("")}</select></label>
        </div>
        <div class="mt-4"><div class="row between wrap gap-2"><label class="label" for="question">Theory question</label>
          <button type="button" class="btn btn-ghost btn-sm" data-act="sample">${OA.icon("Sparkles", 15)} Generate sample question</button></div>
          <textarea class="textarea mt-1" id="question" rows="4" maxlength="3000" placeholder="Paste the question from your past paper, or tap Generate sample question."></textarea></div>

        <div class="mt-5"><div class="row between wrap gap-2"><span class="label">Your answer</span>
          <div class="mode-tabs" role="tablist"><button type="button" role="tab" class="mode-tab${state.mode === "type" ? " on" : ""}" aria-selected="${state.mode === "type"}" data-mode="type">${OA.icon("FileText", 15)} Type it</button>
            <button type="button" role="tab" class="mode-tab${state.mode === "photo" ? " on" : ""}" aria-selected="${state.mode === "photo"}" data-mode="photo">${OA.icon("Camera", 15)} Photo of notebook</button></div></div>
          <div class="mt-2" id="answer-box">${answerBoxHtml()}</div></div>

        ${errorHtml()}
        <button type="button" class="btn btn-accent btn-block mt-5" data-act="mark" ${state.busy ? "disabled" : ""}>${state.busy ? OA.icon("Loader2", 18, "spin") + " Marking your answer… this can take up to a minute" : OA.icon("Send", 18) + " Mark my answer"}</button>
      </section>
      ${resultHtml()}`;
    const q = document.getElementById("question"); if (q) q.value = keptQuestion;
    const a = document.getElementById("answer-text"); if (a) { a.value = state.text; countAnswer(); }
    if (state.result && seen !== state.result) { seen = state.result; const el = document.getElementById("result"); if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ behavior: "smooth", block: "start" }); } }
  }

  function countAnswer() {
    const a = document.getElementById("answer-text"), c = document.getElementById("answer-count");
    if (a && c) c.textContent = String(a.value.length);
  }

  /* ------------------------------ actions ------------------------------ */
  async function loadQuota() {
    const res = await OA.api("/api/theory-quota").catch(() => null);
    if (res && res.status === 401) { window.location.href = "/login?next=/theory-grader"; return; }
    if (res && res.ok) { state.quota = res.data; render(); }
  }

  async function mark() {
    if (state.busy) return;
    const question = (document.getElementById("question").value || "").trim();
    const text = state.text.trim();
    state.error = null;
    if (question.length < 8) { state.error = { text: "Write or generate the theory question first." }; render(); return; }
    if (state.mode === "photo" && !state.photo) { state.error = { text: "Take or choose a photo of your answer first." }; render(); return; }
    if (state.mode === "type" && text.length < 20) { state.error = { text: "Write your answer first (at least a few sentences)." }; render(); return; }
    if (!navigator.onLine) { state.error = { text: "You're offline. Connect to the internet to get your answer marked." }; render(); return; }
    state.busy = true; state.result = null; render();
    try {
      const body = { subject: state.subject, marks: state.marks, question };
      if (state.mode === "photo") body.image = state.photo; else body.answer_text = text;
      const res = await OA.api("/api/grade-theory", { body });
      if (res.status === 401) { window.location.href = "/login?next=/theory-grader"; return; }
      if (!res.ok) { state.error = { text: res.data.error || "Could not mark your answer. Try again.", upgrade: res.data.code === "free_limit" }; if (res.data.code === "free_limit" || res.data.code === "daily_limit") loadQuota(); }
      else { state.result = Object.assign(res.data, { fromPhoto: state.mode === "photo" }); state.quota = res.data.quota || state.quota; }
    } catch (err) { state.error = { text: "The connection dropped while marking. Try again." }; }
    state.busy = false; render();
  }

  OA.on(app, "click", "[data-act]", (e, el) => {
    const act = el.dataset.act;
    if (act === "mark") mark();
    else if (act === "again") { state.result = null; state.photo = null; state.text = ""; state.error = null; const q = document.getElementById("question"); if (q) q.value = ""; render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else if (act === "clear-photo") { state.photo = null; render(); }
    else if (act === "sample") {
      const list = BANK[state.subject] || BANK.biology;
      const pick = list[Math.floor(Math.random() * list.length)];
      state.marks = pick[0]; render();
      document.getElementById("question").value = pick[1];
    }
  });
  OA.on(app, "click", "[data-mode]", (e, el) => { state.mode = el.dataset.mode; state.error = null; render(); });
  app.addEventListener("change", async (e) => {
    if (e.target.id === "subject") state.subject = e.target.value;
    else if (e.target.id === "marks") state.marks = Number(e.target.value) || 10;
    else if (e.target.id === "photo-input" && e.target.files && e.target.files[0]) {
      state.error = null;
      try { state.photo = await shrink(e.target.files[0]); } catch (err) { state.error = { text: err.message }; }
      render();
    }
  });
  app.addEventListener("input", (e) => { if (e.target.id === "answer-text") { state.text = e.target.value; countAnswer(); } });

  render();
  loadQuota();
})();
