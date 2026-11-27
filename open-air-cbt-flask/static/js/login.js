/* =====================================================================
   Login page: two steps.
   1. The student types their email  -> POST /api/auth/send-code  (we email a 6-digit code)
   2. The student types the code     -> POST /api/auth/verify     (signs them in, then we go to the next page)
   ===================================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const card = $("auth");
  const nextUrl = card.dataset.next || "/";

  const state = { email: "", busy: false, cooldown: 0 };
  let cooldownTimer = null;

  function showError(text) {
    const box = $("error");
    box.textContent = text || "";
    box.classList.toggle("hidden", !text);
  }

  // Update buttons so they match the current state.
  function paint() {
    $("send-btn").disabled = state.busy || !$("email").value.trim();
    $("send-btn").innerHTML = (state.busy ? OA.icon("Loader2", 18, "spin") + " " : "") + "Send my code";
    $("verify-btn").disabled = state.busy || $("code").value.length !== 6;
    $("verify-btn").innerHTML = (state.busy ? OA.icon("Loader2", 18, "spin") : OA.icon("Check", 18)) + " Sign in";
    const resend = $("resend-btn");
    resend.disabled = state.cooldown > 0 || state.busy;
    resend.textContent = state.cooldown > 0 ? "Resend in " + state.cooldown + "s" : "Resend code";
  }

  function startCooldown(seconds) {
    state.cooldown = seconds;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      state.cooldown -= 1;
      if (state.cooldown <= 0) { state.cooldown = 0; clearInterval(cooldownTimer); }
      paint();
    }, 1000);
    paint();
  }

  // Step 1: ask the server to email a code.
  async function sendCode(event) {
    if (event) event.preventDefault();
    state.email = $("email").value.trim();
    state.busy = true; showError(""); paint();
    try {
      const res = await OA.api("/api/auth/send-code", { body: { email: state.email } });
      if (!res.ok) throw new Error(res.data.error || "Something went wrong.");
      // Show step 2.
      $("title").textContent = "Check your email";
      $("subtitle").innerHTML = "We sent a 6-digit code to <b>" + OA.esc(state.email) + "</b>. It can take a minute to arrive; check spam too.";
      $("email-form").classList.add("hidden");
      $("code-step").classList.remove("hidden");
      $("code").focus();
      startCooldown(30);
    } catch (err) {
      showError(err.message || "Network problem. Try again.");
    }
    state.busy = false; paint();
  }

  // Step 2: check the code.
  async function verify() {
    const code = $("code").value;
    if (code.length !== 6 || state.busy) return;
    state.busy = true; showError(""); paint();
    try {
      const res = await OA.api("/api/auth/verify", { body: { email: state.email, code: code } });
      if (!res.ok) throw new Error(res.data.error || "Could not sign in.");
      // A full page load, so the new sign-in cookie is used everywhere.
      window.location.href = nextUrl.startsWith("/") && !nextUrl.startsWith("//") ? nextUrl : "/";
    } catch (err) {
      showError(err.message || "Network problem. Try again.");
      $("code").value = "";
      state.busy = false; paint();
    }
  }

  $("email").addEventListener("input", paint);
  $("email-form").addEventListener("submit", sendCode);
  $("code").addEventListener("input", () => {
    $("code").value = $("code").value.replace(/\D/g, "").slice(0, 6);   // digits only
    paint();
    if ($("code").value.length === 6) verify();                          // sign in as soon as 6 digits are typed
  });
  $("verify-btn").addEventListener("click", verify);
  $("resend-btn").addEventListener("click", () => sendCode());
  $("change-email").addEventListener("click", () => {
    $("title").textContent = "Sign in to practise";
    $("subtitle").textContent = "No password. We email you a 6-digit code.";
    $("code-step").classList.add("hidden");
    $("email-form").classList.remove("hidden");
    $("code").value = ""; showError(""); paint();
    $("email").focus();
  });
  paint();
})();
