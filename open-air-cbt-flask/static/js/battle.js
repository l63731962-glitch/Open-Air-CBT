/* =====================================================================
   1v1 Live Speed Battle (/battle)
   10 questions, 3 minutes. Everything is plain HTTP: the page asks the server how the battle is going
   every 3 seconds. The server keeps the answers secret and marks each player, so nobody can cheat.

   Screens:  lobby  ->  waiting (room code + WhatsApp invite)  ->  playing  ->  waiting for the other player  ->  result
   ===================================================================== */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const POLL_MS = 3000;
  const ROOM_KEY = "oa_battle_room";

  const S = {
    screen: "loading",       // loading | lobby | waiting | playing | submitted | result
    me: null,                // the signed-in student
    name: OA.getName(),
    subject: "mathematics",
    code: "",                // the room code
    battle: null,            // the latest answer from the server
    questions: null,         // [{ id, question, options }]
    answers: {},             // { questionId: "A" }
    index: 0,                // current question
    review: null,            // the correct answers (after submitting)
    offset: 0,               // server clock minus this device's clock (ms)
    busy: false, error: null, link: false,
  };
  let pollTimer = null, tickTimer = null, submitting = false;

  const remaining = () => (S.battle && S.battle.endsAt ? Math.max(0, Math.ceil((S.battle.endsAt - (Date.now() + S.offset)) / 1000)) : 0);
  const joinUrl = () => `${location.origin}/battle?room=${S.code}`;
  const subjectName = (b) => OA.subjectLabel(b ? b.subject : S.subject);
  const inviteText = () => `Join my OPEN AIR CBT speed battle! ${subjectName(S.battle)}: 10 questions, 3 minutes. Room code ${S.code}. Tap to play: ${joinUrl()}`;
  const timerClass = (t) => (t <= 20 ? "t-danger" : t <= 60 ? "t-warn" : "");

  /* ------------------------------ saved bits (so a refresh does not lose the battle) ------------------------------ */
  const saveRoom = (code) => { try { localStorage.setItem(ROOM_KEY, code); } catch { /* blocked */ } };
  const forgetRoom = () => { try { localStorage.removeItem(ROOM_KEY); sessionStorage.removeItem("oa_battle_ans_" + S.code); } catch { /* blocked */ } };
  const saveAnswers = () => { try { sessionStorage.setItem("oa_battle_ans_" + S.code, JSON.stringify(S.answers)); } catch { /* blocked */ } };
  const loadAnswers = () => { try { return JSON.parse(sessionStorage.getItem("oa_battle_ans_" + S.code) || "{}"); } catch { return {}; } };

  /* ------------------------------ screens ------------------------------ */
  function header(title) {
    return `<header class="page-head"><a href="/" class="btn btn-ghost">${OA.icon("ArrowLeft", 16)} Dashboard</a>${OA.themeButton()}</header>
      <section class="mt-6"><h1 class="h1">${title}</h1></section>`;
  }
  const err = () => (S.error ? `<div role="alert" class="alert alert-error mt-4">${OA.esc(S.error)}</div>` : "");

  function lobbyHtml() {
    const activated = S.me && S.me.isActivated;
    const prefill = new URLSearchParams(location.search).get("room") || "";
    return `${header("1v1 Speed Battle")}
      <p class="muted mt-2" style="max-width:36rem">Race a friend on the same 10 questions. You both get 3 minutes. The higher score wins, and a tie goes to whoever finishes faster.</p>
      <label class="label mt-6" style="max-width:20rem">Your name in the battle<input class="input" id="name" maxlength="20" value="${OA.esc(S.name)}" placeholder="e.g. Chidera M"></label>
      ${err()}
      <div class="lobby-grid mt-5">
        <section class="glass panel" aria-label="Create a battle"><h2 class="h3">Start a battle</h2>
          <p class="small muted mt-1">Pick a subject, then send the invite link on WhatsApp.</p>
          <label class="label mt-4">Subject<select class="select" id="subject">${OA.SUBJECTS.map((x) => `<option value="${x.slug}" ${x.slug === S.subject ? "selected" : ""}>${OA.esc(x.label)}</option>`).join("")}</select></label>
          ${activated ? `<button type="button" class="btn btn-violet btn-block mt-4" data-act="create" ${S.busy ? "disabled" : ""}>${S.busy ? OA.icon("Loader2", 18, "spin") + " Making your room…" : OA.icon("Swords", 18) + " Create battle"}</button>`
            : `<a href="/billing" class="btn btn-accent btn-block mt-4">${OA.icon("Lock", 18)} Activate to start battles</a><p class="xs muted mt-2">Anyone with a room code can join a battle for free.</p>`}
        </section>
        <section class="glass panel" aria-label="Join a battle"><h2 class="h3">Join a friend</h2>
          <p class="small muted mt-1">Type the 6-character room code, or open the link your friend sent you.</p>
          <label class="label mt-4">Room code<input class="input code-input" id="code" maxlength="6" autocomplete="off" autocapitalize="characters" value="${OA.esc(prefill.toUpperCase().slice(0, 6))}" placeholder="ABC123"></label>
          <button type="button" class="btn btn-accent btn-block mt-4" data-act="join" ${S.busy ? "disabled" : ""}>${OA.icon("Play", 18)} Join battle</button>
        </section>
      </div>`;
  }

  function waitingHtml() {
    const wa = "https://wa.me/?text=" + encodeURIComponent(inviteText());
    return `${header("Waiting for your friend")}
      <section class="glass panel mt-6"><p class="small muted center">Share this code. The battle starts the moment your friend joins.</p>
        <b class="room-code mt-3" aria-label="Room code">${OA.esc(S.code)}</b>
        <p class="center small muted mt-3">${OA.esc(subjectName(S.battle))}, 10 questions, 3 minutes</p>
        <div class="row wrap gap-2 mt-5" style="justify-content:center">
          <a class="btn btn-accent" style="background:#16a34a" href="${OA.esc(wa)}" target="_blank" rel="noopener">${OA.icon("MessageCircle", 16)} Invite on WhatsApp</a>
          <button type="button" class="btn btn-ghost" data-act="copy">${OA.icon("Copy", 16)} ${S.link ? "Copied" : "Copy link"}</button></div>
        <p class="center small muted mt-5"><span class="pulse-dot"></span> Waiting for a player to join…</p>
        <p class="center mt-4"><button type="button" class="btn btn-ghost btn-sm" data-act="leave">Cancel battle</button></p></section>${err()}`;
  }

  function playingHtml() {
    const qs = S.questions || [], q = qs[S.index], t = remaining();
    const opp = S.battle && S.battle.opponent;
    const answered = Object.keys(S.answers).length;
    const opts = OA.LETTERS.map((l) => `<button type="button" class="option${S.answers[q.id] === l ? " on" : ""}" role="radio" aria-checked="${S.answers[q.id] === l}" data-pick="${l}">
        <span class="option-letter">${l}</span><span class="option-text">${OA.rich(q.options[l])}</span></button>`).join("");
    return `<div class="battle-bar"><div><p class="small semibold muted">${OA.esc(subjectName(S.battle))} battle vs <b>${OA.esc(opp ? opp.name : "…")}</b></p>
        <p class="opp-note">${opp && opp.finished ? OA.icon("CircleCheck", 15) + " Opponent has finished" : '<span class="pulse-dot"></span> Opponent is still playing'}</p></div>
      <div id="timer" class="battle-timer ${timerClass(t)}" role="timer" aria-label="Time left">${OA.formatTime(t)}</div></div>
      <div class="battle-dots mt-4" aria-label="Progress">${qs.map((x, i) => `<span class="battle-dot${S.answers[x.id] ? " done" : ""}${i === S.index ? " now" : ""}"></span>`).join("")}</div>
      <section class="glass panel mt-4" aria-live="polite"><p class="small semibold muted">Question ${S.index + 1} of ${qs.length}</p>
        <h2 class="battle-q">${OA.rich(q.question)}</h2>
        <div class="battle-options" role="radiogroup" aria-label="Answer options">${opts}</div>
        <div class="row between mt-5"><button type="button" class="btn btn-ghost" data-step="-1" ${S.index === 0 ? "disabled" : ""}>${OA.icon("ChevronLeft", 18)} Previous</button>
          ${S.index === qs.length - 1 ? `<button type="button" class="btn btn-violet" data-act="finish" ${submitting ? "disabled" : ""}>${OA.icon("Send", 16)} Finish (${answered}/${qs.length} answered)</button>`
            : `<button type="button" class="btn btn-accent" data-step="1">Next ${OA.icon("ChevronRight", 18)}</button>`}</div></section>${err()}`;
  }

  function submittedHtml() {
    const b = S.battle;
    return `${header("Answers sent")}
      <section class="glass panel mt-6 center"><p class="display bold" style="font-size:1.5rem">${b && b.you && b.you.score != null ? `You scored ${b.you.score}/${b.total}` : "Waiting for the result…"}</p>
        <p class="muted mt-2"><span class="pulse-dot"></span> Waiting for ${OA.esc(b && b.opponent ? b.opponent.name : "your opponent")} to finish…</p>
        <p class="xs faint mt-2">The result appears here by itself. If they have gone quiet, it appears when the 3 minutes are over.</p></section>${err()}`;
  }

  function resultHtml() {
    const b = S.battle, you = b.you, opp = b.opponent || { name: "Opponent", score: 0, time: null };
    const win = b.winner === "you", lose = b.winner === "opponent";
    const banner = win ? "You win!" : lose ? `${OA.esc(opp.name)} wins` : "It's a tie";
    const side = (who, cls) => `<div class="vs-side${cls}"><p class="vs-name">${OA.esc(who.name)}</p><p class="vs-score">${who.score == null ? "–" : who.score}<span class="small muted">/${b.total}</span></p>
        <p class="xs muted">${who.time != null ? OA.formatTime(who.time) + " used" : ""}</p></div>`;
    const review = S.review && S.questions ? `<h3 class="h3 mt-6">Check your answers</h3><ul class="stack mt-3" style="gap:.5rem">${S.review.map((r, i) => {
      const q = (S.questions || []).find((x) => x.id === r.id); if (!q) return "";
      const ok = r.yours === r.answer;
      return `<li class="review-option ${ok ? "is-right" : "is-wrong"}"><span class="review-letter">${i + 1}</span><span class="grow small">${OA.rich(q.question)}</span>
        <span class="xs bold" style="white-space:nowrap">${ok ? "Correct" : `${r.yours || "–"} → ${r.answer}`}</span></li>`; }).join("")}</ul>` : "";
    const share = `https://wa.me/?text=${encodeURIComponent(`I ${win ? "beat" : lose ? "lost to" : "tied with"} ${opp.name} in an OPEN AIR CBT ${subjectName(b)} speed battle: ${you.score}/${b.total} to ${opp.score}/${b.total}. Think you can beat me? ${location.origin}/battle`)}`;
    return `${header("Battle result")}
      <section class="glass panel mt-6"><p class="winner-banner" style="color:${win ? "#059669" : lose ? "#dc2626" : "inherit"}">${banner}</p>
        <div class="vs-grid">${side(you, win ? " win" : "")}<div class="vs-mid">VS</div>${side(opp, lose ? " win" : "")}</div>
        <div class="row wrap gap-2 mt-5" style="justify-content:center">
          <button type="button" class="btn btn-violet" data-act="again">${OA.icon("Swords", 16)} New battle</button>
          <a class="btn btn-accent" style="background:#16a34a" href="${OA.esc(share)}" target="_blank" rel="noopener">${OA.icon("MessageCircle", 16)} Share result</a></div>
        ${review}</section>`;
  }

  function draw() {
    const html = S.screen === "lobby" ? lobbyHtml() : S.screen === "waiting" ? waitingHtml() : S.screen === "playing" ? playingHtml()
      : S.screen === "submitted" ? submittedHtml() : S.screen === "result" ? resultHtml() : `<p class="muted">Loading…</p>`;
    const keepName = document.getElementById("name"), keepCode = document.getElementById("code");
    if (keepName) S.name = keepName.value;
    const typedCode = keepCode ? keepCode.value : null;
    app.innerHTML = html;
    if (typedCode !== null && S.screen === "lobby" && document.getElementById("code")) document.getElementById("code").value = typedCode;
  }

  /* ------------------------------ talking to the server ------------------------------ */
  function apply(state) {
    const wasPlaying = S.screen === "playing";
    S.battle = state;
    S.offset = state.serverNow - Date.now();
    if (state.questions) { S.questions = state.questions; S.answers = Object.assign(loadAnswers(), S.answers); }
    if (state.status === "expired") { S.error = "This room has expired. Make a new battle."; leave(); return; }
    if (state.status === "completed") { S.screen = "result"; stopPolling(); }
    else if (state.you.finished) S.screen = "submitted";
    else if (state.status === "active") {
      if (!S.questions) { S.screen = "loading"; fetchState(true); return; }       // joined: we need the questions
      if (S.screen !== "playing") { S.screen = "playing"; S.index = 0; startTicking(); }
    } else S.screen = "waiting";
    if (wasPlaying && S.screen === "playing") {                                      // mid-battle: only refresh the opponent note, so taps are never lost
      const note = app.querySelector(".opp-note"), opp = state.opponent;
      if (note) note.innerHTML = opp && opp.finished ? OA.icon("CircleCheck", 15) + " Opponent has finished" : '<span class="pulse-dot"></span> Opponent is still playing';
      return;
    }
    draw();
  }

  async function fetchState(withQuestions) {
    if (!S.code) return;
    const res = await OA.api(`/api/battle/status/${S.code}${withQuestions ? "?q=1" : ""}`).catch(() => null);
    if (!res) return;                                                               // connection hiccup: try again at the next poll
    if (res.status === 401) { location.href = "/login?next=" + encodeURIComponent("/battle?room=" + S.code); return; }
    if (res.status === 404) { S.error = "That battle no longer exists."; leave(); return; }
    if (res.status === 403) { leave(); return; }
    if (res.ok) apply(res.data);
  }

  function startPolling() {
    stopPolling();
    const loop = async () => {
      if (document.visibilityState === "visible" || S.screen === "playing") await fetchState(S.screen === "playing" && !S.questions);
      pollTimer = setTimeout(loop, POLL_MS);
    };
    pollTimer = setTimeout(loop, POLL_MS);
  }
  const stopPolling = () => { clearTimeout(pollTimer); pollTimer = null; };

  function startTicking() {
    clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      if (S.screen !== "playing") { clearInterval(tickTimer); return; }
      const t = remaining(), el = document.getElementById("timer");
      if (el) { el.textContent = OA.formatTime(t); el.className = "battle-timer " + timerClass(t); }
      if (t <= 0) finish(true);
    }, 250);
  }

  async function finish(auto) {
    if (submitting || S.screen !== "playing") return;
    submitting = true; S.error = null; if (!auto) draw();
    const res = await OA.api("/api/battle/submit", { body: { room_code: S.code, answers: S.answers } }).catch(() => null);
    submitting = false;
    if (!res || !res.ok) {
      S.error = (res && res.data.error) || "Could not send your answers. Check your connection.";
      if (res && (res.data.code === "not_active" || res.status === 403)) { leave(); return; }
      draw(); setTimeout(() => { if (S.screen === "playing") finish(true); }, 2500);      // keep trying while the connection is back
      return;
    }
    S.review = res.data.review; S.screen = "submitted";
    S.battle = Object.assign({}, S.battle, { you: Object.assign({}, S.battle.you, { finished: true, score: res.data.score }) });
    clearInterval(tickTimer); draw(); fetchState(false);
  }

  function enter(state, code) {
    S.code = code; saveRoom(code); S.answers = loadAnswers(); S.questions = null; S.review = null; S.error = null;
    history.replaceState(null, "", "/battle?room=" + code);
    startPolling();
    apply(state);
  }

  function leave() {
    stopPolling(); clearInterval(tickTimer);
    forgetRoom();
    S.screen = "lobby"; S.code = ""; S.battle = null; S.questions = null; S.answers = {}; S.review = null; S.busy = false;
    history.replaceState(null, "", "/battle");
    draw();
  }

  async function create() {
    S.name = (document.getElementById("name") || {}).value || S.name; S.name = OA.setName(S.name);
    S.subject = document.getElementById("subject").value;
    S.busy = true; S.error = null; draw();
    const res = await OA.api("/api/battle/create", { body: { subject: S.subject, name: S.name } }).catch(() => null);
    S.busy = false;
    if (!res || !res.ok) { S.error = (res && res.data.error) || "Could not make the room. Check your connection."; draw(); return; }
    const st = await OA.api(`/api/battle/status/${res.data.roomCode}`).catch(() => null);
    if (st && st.ok) enter(st.data, res.data.roomCode); else { S.error = "The room was made but could not be opened. Refresh the page."; draw(); }
  }

  async function join() {
    S.name = OA.setName((document.getElementById("name") || {}).value || S.name);
    const code = ((document.getElementById("code") || {}).value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length !== 6) { S.error = "Enter the 6-character room code."; draw(); return; }
    S.busy = true; S.error = null; draw();
    const res = await OA.api("/api/battle/join", { body: { room_code: code, name: S.name } }).catch(() => null);
    S.busy = false;
    if (!res || !res.ok) { S.error = (res && res.data.error) || "Could not join. Check your connection."; draw(); return; }
    enter(res.data, code);
  }

  /* ------------------------------ clicks ------------------------------ */
  OA.on(app, "click", "[data-act]", async (e, el) => {
    const act = el.dataset.act;
    if (act === "create") create();
    else if (act === "join") join();
    else if (act === "finish") finish(false);
    else if (act === "leave" || act === "again") leave();
    else if (act === "copy") { try { await navigator.clipboard.writeText(inviteText()); } catch { /* ignore */ } S.link = true; draw(); setTimeout(() => { S.link = false; if (S.screen === "waiting") draw(); }, 1500); }
  });
  OA.on(app, "click", "[data-pick]", (e, el) => {
    const q = S.questions[S.index];
    S.answers[q.id] = el.dataset.pick; saveAnswers();
    const last = S.index === S.questions.length - 1;
    if (!last) { S.index++; }
    draw();
  });
  OA.on(app, "click", "[data-step]", (e, el) => { S.index = Math.min(Math.max(S.index + Number(el.dataset.step), 0), S.questions.length - 1); draw(); });
  app.addEventListener("input", (e) => { if (e.target.id === "code") e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
  window.addEventListener("keydown", (e) => {
    if (S.screen !== "playing" || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || "")) return;
    const k = e.key.toLowerCase();
    if ("abcd".includes(k) && k.length === 1) { const b = app.querySelector(`[data-pick="${k.toUpperCase()}"]`); if (b) { b.click(); e.preventDefault(); } }
    else if (k === "p" || k === "arrowleft") { const b = app.querySelector('[data-step="-1"]'); if (b && !b.disabled) b.click(); }
    else if (k === "n" || k === "arrowright") { const b = app.querySelector('[data-step="1"]'); if (b) b.click(); }
  });
  app.addEventListener("change", (e) => { if (e.target.id === "subject") S.subject = e.target.value; });

  /* ------------------------------ start ------------------------------ */
  (async function start() {
    draw();
    S.me = await OA.loadMe().catch(() => null);
    if (!S.me) { location.href = "/login?next=" + encodeURIComponent(location.pathname + location.search); return; }
    let code = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
    if (!code) { try { code = localStorage.getItem(ROOM_KEY) || ""; } catch { code = ""; } }
    if (code.length === 6) {
      S.code = code;
      const res = await OA.api(`/api/battle/status/${code}?q=1`).catch(() => null);
      if (res && res.ok) { enter(res.data, code); return; }                          // we are already in this room: carry on
      S.code = "";
      if (res && res.status === 404) forgetRoom();
    }
    S.screen = "lobby"; draw();
  })();
})();
