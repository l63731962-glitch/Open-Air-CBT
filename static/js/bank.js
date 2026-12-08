/* Owner page: the AI practice-question bank. See services/aibank.py for what the bank is and why it exists. */
(function () {
  "use strict";
  const app = document.getElementById("app");
  let data = null, timer = null, msg = "";

  function draw() {
    const d = data, job = d.job;
    const rows = d.subjects.map((s) => {
      const have = d.counts[s.slug] || {};
      const cells = s.topics.map((t) => `<li><span>${OA.esc(t)}</span><b>${have[t] || 0}</b></li>`).join("");
      return `<section class="glass" style="padding:1rem;margin-top:1rem"><h2 class="h3" style="font-size:1rem">${OA.esc(s.label)}</h2><ul class="stack small" style="gap:.25rem;margin-top:.5rem">${cells}</ul></section>`;
    }).join("");
    const options = `<option value="all">Every subject</option>` + d.subjects.map((s) => `<option value="${s.slug}">${OA.esc(s.label)}</option>`).join("");
    const status = job.running
      ? `<p class="small mt-3"><b>Working:</b> ${OA.esc(job.label)}. ${job.done} of ${job.total} batches finished, ${job.added} questions saved so far.</p>`
      : job.total ? `<p class="small mt-3">Last fill (${OA.esc(job.label)}): ${job.added} questions saved from ${job.total} batches.</p>` : "";
    app.innerHTML = `
      <header class="row between wrap gap-3 pt-6"><a href="/admin" class="btn btn-ghost btn-sm">${OA.icon("ArrowLeft", 16)} Back to the dashboard</a>${OA.themeButton()}</header>
      <h1 class="display extrabold mt-6" style="font-size:2rem;letter-spacing:-.02em">Question bank</h1>
      <p class="muted mt-1" style="max-width:40rem">Real JAMB and WAEC questions always come first. When a syllabus topic has too few real questions, the app uses AI practice questions from this bank,
        labelled "AI practice question". Each one was written by the AI and then solved again by a second AI call; only the ones where both agree are saved.
        Filling the bank now means students never wait for the AI. If you find a wrong question, delete its row in the Supabase table <b>ai_questions</b>.</p>
      ${d.aiOn ? "" : `<p class="alert alert-warn mt-3">No AI key is set (OPENAI_API_KEY), so the bank cannot be filled.</p>`}
      <section class="glass mt-4" style="padding:1rem">
        <form id="fill" class="row wrap gap-3" style="align-items:flex-end">
          <label class="label">Subject<select class="select" id="subject">${options}</select></label>
          <label class="label">Rounds (each round is about 5 to 8 questions per topic)<select class="select" id="rounds"><option>1</option><option selected>2</option><option>3</option><option>4</option><option>6</option></select></label>
          <button class="btn btn-accent" type="submit" ${job.running || !d.aiOn ? "disabled" : ""}>${OA.icon("Sparkles", 16)} Fill the bank</button>
        </form>
        <p class="xs muted mt-2">AI calls left today: <b>${d.callsLeft}</b> (the limit is AI_QUESTION_CALLS_PER_DAY in services/config.py). One batch uses 2 calls: one to write and one to check.</p>
        ${msg ? `<p class="small mt-2" role="status">${OA.esc(msg)}</p>` : ""}${status}
      </section>
      ${rows}`;
  }

  async function load() {
    const res = await OA.api("/api/admin/bank");
    if (!res.ok) { app.innerHTML = `<p class="alert alert-warn">Could not load the question bank (${res.status}).</p>`; return; }
    data = res.data;
    draw();
    clearTimeout(timer);
    if (data.job.running) timer = setTimeout(load, 4000);
  }

  OA.on(app, "submit", "#fill", async (e) => {
    e.preventDefault();
    const res = await OA.api("/api/admin/fill-bank", { body: { subject: OA.$("#subject").value, rounds: Number(OA.$("#rounds").value) } });
    msg = res.data && res.data.message ? res.data.message : "Could not start.";
    load();
  });
  load();
})();
