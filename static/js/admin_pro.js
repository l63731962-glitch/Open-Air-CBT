/* Owner page /admin/pro: Pro numbers, the course cut-off marks students can choose, and the National Mock prize winners. */
(function () {
  "use strict";
  const app = document.getElementById("app");
  let data = null, msg = "";

  function winnersHtml(w, title) {
    if (!w || !w.top.length) return `<p class="small muted mt-2">${OA.esc(title)} (${OA.esc(w ? w.month : "")}): no National Mock scores.</p>`;
    return `<p class="semibold mt-3">${OA.esc(title)}: ${OA.esc(w.month)}</p><ol class="board">${w.top.map((r) =>
      `<li><span class="medal">${["🥇", "🥈", "🥉"][r.rank - 1]}</span><span>${OA.esc(r.name)} <span class="xs faint">${OA.esc(r.email || "")}</span></span><span class="mono">${r.score}/400</span><span class="xs faint">${OA.formatTime(r.seconds)}</span></li>`).join("")}</ol>`;
  }

  function draw() {
    const n = data.numbers;
    const courses = data.courses.length ? `<ul class="divide small mt-3">${data.courses.map((c) => `<li class="row between gap-2" style="padding:.5rem 0">
        <span><b>${OA.esc(c.university)}</b>: ${OA.esc(c.course)}${c.note ? ` <span class="xs faint">${OA.esc(c.note)}</span>` : ""}</span>
        <span class="row gap-2"><span class="mono bold">${c.cutoff}</span><button type="button" class="btn btn-ghost btn-sm" data-del="${c.id}" aria-label="Delete">${OA.icon("Trash2", 14)}</button></span></li>`).join("")}</ul>`
      : `<p class="small muted mt-3">No courses yet. Students can still type their own target score.</p>`;
    app.innerHTML = `
      <header class="row between wrap gap-3 pt-6"><a href="/admin" class="btn btn-ghost btn-sm">${OA.icon("ArrowLeft", 16)} Back to the dashboard</a>${OA.themeButton()}</header>
      <h1 class="display extrabold mt-6" style="font-size:2rem;letter-spacing:-.02em">TOKLAK Pro</h1>
      <p class="muted mt-1">${OA.naira(OA.cfg.proPrice || 2000)} for ${OA.cfg.proDays || 30} days, on top of the lifetime activation. Pro keys are made on the dashboard under Activation keys (choose "TOKLAK Pro").</p>
      <section class="stat-row mt-4" style="display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))">
        <div class="glass pro-card"><p class="small muted">Pro students now</p><p class="big-num">${n.activePro}</p></div>
        <div class="glass pro-card"><p class="small muted">Pro payments this month</p><p class="big-num">${n.proPaymentsMonth}</p></div>
        <div class="glass pro-card"><p class="small muted">Pro money this month</p><p class="big-num" style="font-size:2rem">${OA.nairaK(n.proRevenueKobo)}</p></div>
        <div class="glass pro-card"><p class="small muted">Free months given (guarantee)</p><p class="big-num">${n.freeMonthsGiven}</p></div>
      </section>
      <section class="glass pro-card mt-4"><h2 class="h3">Course cut-off marks</h2>
        <p class="small muted mt-1">Students pick from this list when they set their score target. Cut-offs change every year: use the current official figures from each university or JAMB, and update them each year.</p>
        <form id="course-form" class="form-grid">
          <label class="label">University<input class="input" id="c-uni" maxlength="80" placeholder="e.g. University of Nigeria, Nsukka" required></label>
          <label class="label">Course<input class="input" id="c-course" maxlength="80" placeholder="e.g. Medicine and Surgery" required></label>
          <label class="label">Cut-off mark (100 to 400)<input class="input" id="c-cut" type="number" min="100" max="400" required></label>
          <label class="label">Note (optional)<input class="input" id="c-note" maxlength="120" placeholder="e.g. 2026 departmental cut-off"></label>
          <button class="btn btn-accent" type="submit">Add or update</button>
        </form>${msg ? `<p class="small mt-2" role="status">${OA.esc(msg)}</p>` : ""}${courses}</section>
      <section class="glass pro-card mt-4"><h2 class="h3">${OA.icon("Trophy", 18)} Saturday National Mock prizes</h2>
        <p class="small muted mt-1">Best Saturday score of each Pro student in the month (a faster time wins a tie). You send the prizes yourself; contact the winners by email.</p>
        ${winnersHtml(data.winners[0], "This month so far")}${winnersHtml(data.winners[1], "Last month (final)")}</section>`;
  }

  async function load() {
    const res = await OA.api("/api/admin/pro");
    if (!res.ok) { app.innerHTML = `<p class="alert alert-warn mt-8">${OA.esc((res.data && res.data.error) || "Could not load (" + res.status + ").")}</p>`; return; }
    data = res.data; draw();
  }

  app.addEventListener("submit", async (e) => {
    if (e.target.id !== "course-form") return;
    e.preventDefault();
    const res = await OA.api("/api/admin/courses", { body: { university: OA.$("#c-uni").value, course: OA.$("#c-course").value, cutoff: Number(OA.$("#c-cut").value), note: OA.$("#c-note").value } });
    msg = res.ok ? "Saved." : (res.data.error || "Could not save.");
    if (res.ok) data.courses = res.data.courses;
    draw();
  });
  OA.on(app, "click", "[data-del]", async (e, el) => {
    if (!window.confirm("Delete this course?")) return;
    const res = await OA.api("/api/admin/courses/" + el.dataset.del, { method: "DELETE" });
    if (res.ok) { data.courses = res.data.courses; msg = "Deleted."; draw(); }
  });
  load();
})();
